/* livre.jsx — helpers ExtendScript (ES3) das ferramentas da aba LIVRE (DECUPA.VIDEO v4).
   Complementa o jsx/editar.jsx (que NÃO é modificado): aqui entram só as ações
   pontuais que ele não cobre — trocar 1 clipe no lugar, mover 1 corte pra batida
   e lâmina (razor) numa batida. Todas devolvem "OK ..." ou "ERRO ...".

   Regra da casa: nada é apagado sem querer — 'trocar' sobrescreve EXATAMENTE o
   espaço do clipe alvo (mesma track, mesmo start, mesma duração; Ctrl+Z desfaz),
   'cola' só MOVE, e o razor só corta (não remove nada).

   Cada evalFile carrega SÓ este arquivo, então os helpers pequenos do editar.jsx
   são duplicados aqui de propósito (mesma matemática). */

var LV_TICKS_POR_S = 254016000000;   // ticks por segundo no Premiere
var LV_LIXEIRA_SUBCLIP_PREFIX = "DECUPA_VIDEO_LIXEIRA_TROCAR_";
var _lvLixeiraSubclipSeq = 0;
var _lvBuscaProjetoInconclusiva = false;

function _lvSeq() {
  var seq = app.project.activeSequence;
  if (!seq) { return null; }
  return seq;
}

function _lvNum(x, d) { var v = parseFloat(x); return isNaN(v) ? (d || 0) : v; }
function _lvParse(s) { try { return eval("(" + s + ")"); } catch (e) { return null; } }

function _lvTrackBloqueada(seq, trackIdx) {
  try { return seq.videoTracks[trackIdx].isLocked(); } catch (e) { return false; }
}
function _lvTrackAudioBloqueada(seq, trackIdx) {
  try { return seq.audioTracks[trackIdx].isLocked(); } catch (e) { return false; }
}

var _livreUltimaMidia = null;
function _lvCanonPath(path) {
  return String(path || "").replace(/\\/g, "/").replace(/\/+/g, "/").toLowerCase();
}
function _lvItemEhSubclip(item) {
  if (!item) { return true; }
  try {
    var colunas = _lvParse(item.getProjectColumnsMetadata());
    if (colunas instanceof Array || Object.prototype.toString.call(colunas) === "[object Array]") {
      for (var i = 0; i < colunas.length; i++) {
        var id = String(colunas[i].ColumnID || "");
        if (id !== "Column.Intrinsic.SubclipStart" &&
            id !== "Column.Intrinsic.SubclipEnd" &&
            id !== "Column.Intrinsic.SubclipDuration") { continue; }
        var valor = String(colunas[i].ColumnValue || "").replace(/^\s+|\s+$/g, "");
        if (valor && valor !== "0") { return true; }
      }
    }
  } catch (eM) {}
  try {
    return /\[DECUPA\.VIDEO VIDEO\]$/.test(String(item.name || ""));
  } catch (eN) { return false; }
}
function _lvMasterProjeto(path) {
  var pedido = _lvCanonPath(path), matches = null, melhor = null, melhorDur = -1;
  if (!pedido) { return null; }
  try {
    matches = app.project.rootItem.findItemsMatchingMediaPath(String(path).replace(/\//g, "\\"), 1);
  } catch (eF) { matches = null; }
  if (!matches) { return null; }
  for (var i = 0; i < matches.length; i++) {
    var item = matches[i], real = "";
    try { real = _lvCanonPath(item.getMediaPath()); } catch (eP) {}
    if (real !== pedido) { continue; }
    var limites = _lvLimitesMidia(item), dur = limites ? limites.fim - limites.ini : 0;
    if (!melhor || dur > melhorDur) { melhor = item; melhorDur = dur; }
  }
  return melhor;
}
// Algumas selecoes sao subclips/copies do mesmo mediaPath e nao aceitam
// attachProxy, embora o ProjectItem master correspondente ja tenha um proxy.
// Reutiliza somente um proxy unico do mesmo mediaPath; nunca altera o item
// encontrado nem troca a identidade/fingerprint do clipe selecionado.
function _lvProxyCompartilhado(path) {
  var pedido = _lvCanonPath(path), matches = null, unico = "", vistos = {};
  if (!pedido) { return ""; }
  try {
    matches = app.project.rootItem.findItemsMatchingMediaPath(String(path).replace(/\//g, "\\"), 1);
  } catch (eF) { matches = null; }
  if (!matches) { return ""; }
  for (var i = 0; i < matches.length; i++) {
    var item = matches[i], real = "", proxy = "";
    try { real = _lvCanonPath(item.getMediaPath()); } catch (eP) {}
    if (real !== pedido) { continue; }
    try {
      if (item.hasProxy && item.hasProxy()) { proxy = String(item.getProxyPath() || ""); }
    } catch (eH) { proxy = ""; }
    if (!proxy || /^0$/.test(proxy)) { continue; }
    var chave = _lvCanonPath(proxy);
    if (!chave) { continue; }
    vistos[chave] = proxy;
  }
  for (var k in vistos) {
    if (!Object.prototype.hasOwnProperty.call(vistos, k)) { continue; }
    if (unico && _lvCanonPath(unico) !== k) { return ""; }
    unico = String(vistos[k]);
  }
  return unico;
}
function _lvAcharOuImportar(path) {
  var master = _lvMasterProjeto(path);
  if (master) {
    _livreUltimaMidia = { pedido: String(path || ""), "final": String(path || ""),
      existe: true, origem: "master do projeto", item: master };
    return master;
  }
  /* O Trocar pode precisar importar um master que ainda não existe no projeto.
     Guardamos a árvore ANTES da importação para que só esse item novo — nunca
     mídia preexistente do editor — possa ser removido se a troca falhar. */
  var nodesAntes = _lvSnapshotProjetoNodeIds();
  var tinhaImportados = !!_lvBinPorCaminho("DECUPAGEM/IMPORTADOS");
  var tinhaDecupagem = !!_lvBinPorCaminho("DECUPAGEM");
  var r = midiaAcharOuImportar(path, "DECUPAGEM/IMPORTADOS");
  _livreUltimaMidia = r;
  master = r ? _lvMasterProjeto(r["final"] || path) : null;
  if (master) { r.item = master; }
  else if (r && r.item && !_lvItemEhSubclip(r.item)) { master = r.item; }
  if (master && r) {
    var nodeId = "";
    try { nodeId = String(master.nodeId || ""); } catch (eN) {}
    r.importadoNestaOperacao = !!(nodesAntes && nodeId && !nodesAntes[nodeId]);
    r.binImportadosCriadoNestaOperacao = r.importadoNestaOperacao && !tinhaImportados;
    r.binDecupagemCriadoNestaOperacao = r.importadoNestaOperacao && !tinhaDecupagem;
    return master;
  }
  return null;
}

/* clipe de vídeo na track `trackIdx` cujo start bate com startS (tolerância 1/2 frame ~ 20ms) */
function _lvClipeEm(seq, trackIdx, startS) {
  if (trackIdx < 0 || trackIdx >= seq.videoTracks.numTracks) { return null; }
  var tr = seq.videoTracks[trackIdx];
  var melhor = null, dmin = 0.02;
  for (var c = 0; c < tr.clips.numItems; c++) {
    var cl = tr.clips[c];
    var d = Math.abs(cl.start.seconds - startS);
    if (d <= dmin) { dmin = d; melhor = cl; }
  }
  return melhor;
}

function _lvIndexarVideo(seq) {
  var out = {};
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var arr = [], clips = seq.videoTracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) {
      try { arr.push({ clip: clips[c], inicio: clips[c].start.seconds, fim: clips[c].end.seconds }); } catch (e) {}
    }
    out[t] = arr;
  }
  return out;
}
function _lvClipeIndexado(indice, trackIdx, startS) {
  var arr = indice[trackIdx] || [], melhor = null, dmin = 0.02;
  for (var i = 0; i < arr.length; i++) {
    var d = Math.abs(arr[i].inicio - startS);
    if (d <= dmin) { dmin = d; melhor = arr[i].clip; }
  }
  return melhor;
}
function _lvLimitesIndexados(indice, trackIdx, tS) {
  var arr = indice[trackIdx] || [], dentro = false, naBorda = false;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].inicio + 0.0005 < tS && tS < arr[i].fim - 0.0005) { dentro = true; break; }
    if (Math.abs(arr[i].inicio - tS) < 0.0005 || Math.abs(arr[i].fim - tS) < 0.0005) { naBorda = true; }
  }
  return { dentro: dentro, naBorda: naBorda };
}
function _lvIndexarBordas(seq, tocados) {
  var out = {};
  for (var key in tocados) {
    if (!tocados.hasOwnProperty(key)) { continue; }
    var t = parseInt(key, 10), bordas = {}, clips = seq.videoTracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) {
      try {
        bordas[Math.round(clips[c].start.seconds * 10000)] = true;
        bordas[Math.round(clips[c].end.seconds * 10000)] = true;
      } catch (e) {}
    }
    out[t] = bordas;
  }
  return out;
}
function _lvTemBordaIndexada(indice, trackIdx, tS) {
  var bordas = indice[trackIdx] || {}, alvo = Math.round(tS * 10000);
  for (var d = -5; d <= 5; d++) { if (bordas[alvo + d]) { return true; } }
  return false;
}

function _lvClipeDoPlano(track, retrato, tS, fps) {
  var margem = 1.05 / (fps > 0 ? fps : 30);
  retrato = retrato || {};
  for (var i = 0; i < track.clips.numItems; i++) {
    var cl = track.clips[i], nodeId = "", inicio = NaN, fim = NaN, entrada = NaN;
    try {
      nodeId = String(cl.projectItem.nodeId || "");
      inicio = Number(cl.start.seconds); fim = Number(cl.end.seconds);
      entrada = Number(cl.inPoint.seconds);
    } catch (e) { continue; }
    if (!(inicio + 0.0005 < tS && tS < fim - 0.0005)) { continue; }
    if (retrato.nodeId && nodeId !== String(retrato.nodeId)) { continue; }
    if (retrato.start !== undefined && Math.abs(inicio - Number(retrato.start)) > margem) { continue; }
    if (retrato.end !== undefined && Math.abs(fim - Number(retrato.end)) > margem) { continue; }
    if (retrato.inPoint !== undefined && Math.abs(entrada - Number(retrato.inPoint)) > margem) { continue; }
    return cl;
  }
  return null;
}

function _lvClipePlanoIndexado(indice, trackIdx, retrato, tS, fps) {
  var arr = indice[trackIdx] || [], margem = 1.05 / (fps > 0 ? fps : 30);
  retrato = retrato || {};
  for (var i = 0; i < arr.length; i++) {
    var cl = arr[i].clip, nodeId = "", entrada = NaN;
    if (!(arr[i].inicio + 0.0005 < tS && tS < arr[i].fim - 0.0005)) { continue; }
    try {
      nodeId = String(cl.projectItem.nodeId || "");
      entrada = Number(cl.inPoint.seconds);
    } catch (e) { continue; }
    if (retrato.nodeId && nodeId !== String(retrato.nodeId)) { continue; }
    if (retrato.start !== undefined && Math.abs(arr[i].inicio - Number(retrato.start)) > margem) { continue; }
    if (retrato.end !== undefined && Math.abs(arr[i].fim - Number(retrato.end)) > margem) { continue; }
    if (retrato.inPoint !== undefined && Math.abs(entrada - Number(retrato.inPoint)) > margem) { continue; }
    return cl;
  }
  return null;
}

function _lvTemBordaTrack(track, tS, fps) {
  var margem = 1.05 / (fps > 0 ? fps : 30);
  for (var i = 0; i < track.clips.numItems; i++) {
    try {
      if (Math.abs(Number(track.clips[i].start.seconds) - tS) <= margem ||
          Math.abs(Number(track.clips[i].end.seconds) - tS) <= margem) { return true; }
    } catch (e) {}
  }
  return false;
}

function _lvUndoIndice() {
  try { return Number(qe.project.undoStackIndex()); } catch (e) { return -1; }
}
function _lvDesfazerAteIndice(indice, limite) {
  if (!(indice >= 0)) { return false; }
  for (var i = 0; i < Math.max(1, limite); i++) {
    var atual = _lvUndoIndice();
    if (atual === indice) { return true; }
    if (!(atual > indice)) { return false; }
    try { qe.project.undo(); } catch (e) { return false; }
  }
  return _lvUndoIndice() === indice;
}

/* Descobre os limites reais que o ProjectItem expuser. Sem limite confirmado,
   o Premiere recebe a duracao pedida e decide a disponibilidade sem esticar. */
function _lvLimitesMidia(item) {
  var inicio = 0, fim = 0, v = null;
  try {
    if (item.duration) {
      v = item.duration.seconds !== undefined ? item.duration.seconds : item.duration;
      fim = _lvNum(v);
    }
  } catch (eD) {}
  if (!(fim > inicio)) {
    try {
      var colunas = _lvParse(item.getProjectColumnsMetadata());
      if (colunas instanceof Array || Object.prototype.toString.call(colunas) === "[object Array]") {
        var ids = ["Column.Intrinsic.VideoDuration", "Column.Intrinsic.MediaDuration",
          "Column.Intrinsic.AudioDuration"];
        for (var p = 0; p < ids.length && !(fim > inicio); p++) {
          for (var c = 0; c < colunas.length; c++) {
            if (String(colunas[c].ColumnID || "") !== ids[p]) { continue; }
            var ticks = Number(colunas[c].ColumnValue);
            if (isFinite(ticks) && ticks > 0) { fim = ticks / LV_TICKS_POR_S; }
            break;
          }
        }
      }
    } catch (eM) {}
  }
  try {
    if (!(fim > inicio) && item.getOutPoint) {
      var pontoFim = item.getOutPoint(1), pontoIni = item.getInPoint ? item.getInPoint() : null;
      var saida = pontoFim && pontoFim.seconds !== undefined ? _lvNum(pontoFim.seconds) : _lvNum(pontoFim);
      var entrada = pontoIni && pontoIni.seconds !== undefined ? _lvNum(pontoIni.seconds) : _lvNum(pontoIni);
      fim = Math.max(0, saida - entrada);
    }
  } catch (eO) {}
  if (!(fim > inicio + 0.0005)) { return null; }
  return { ini: inicio, fim: fim };
}

function _lvFaixaMetadados(item) {
  var mediaStart = NaN, mediaEnd = NaN, subStart = NaN, subEnd = NaN;
  try {
    var colunas = _lvParse(item.getProjectColumnsMetadata());
    if (!(colunas instanceof Array) &&
        Object.prototype.toString.call(colunas) !== "[object Array]") { return null; }
    for (var i = 0; i < colunas.length; i++) {
      var id = String(colunas[i].ColumnID || ""), valor = Number(colunas[i].ColumnValue);
      if (!isFinite(valor)) { continue; }
      if (id === "Column.Intrinsic.MediaStart") { mediaStart = valor; }
      else if (id === "Column.Intrinsic.MediaEnd") { mediaEnd = valor; }
      else if (id === "Column.Intrinsic.SubclipStart") { subStart = valor; }
      else if (id === "Column.Intrinsic.SubclipEnd") { subEnd = valor; }
    }
  } catch (eM) { return null; }
  return { mediaStart: mediaStart, mediaEnd: mediaEnd,
    subStart: subStart, subEnd: subEnd };
}

/* MediaStart/End do ProjectItem subclip acompanham a faixa do próprio subclip
   em algumas versões do Premiere. SubclipStart/End, porém, podem continuar no
   relógio absoluto do master. Nessa forma, subtrair MediaStart do *subclip*
   reduz tudo a [0,duração] e acusa "outro trecho" num overwrite correto.
   Preferimos a origem do master; se o host já expõe SubclipStart/End relativos,
   usamos zero. O fallback antigo só vale quando o master não oferece a faixa. */
function _lvJanelaSubclipMetadados(item, master) {
  var meta = _lvFaixaMetadados(item), masterMeta = _lvFaixaMetadados(master);
  if (!meta || !isFinite(meta.subStart) || !isFinite(meta.subEnd) ||
      !(meta.subEnd > meta.subStart)) { return null; }
  var origem = NaN, base = "", folga = LV_TICKS_POR_S * 0.001;
  if (masterMeta && isFinite(masterMeta.mediaStart)) {
    var masterFim = masterMeta.mediaEnd, durMaster = masterFim - masterMeta.mediaStart;
    var absoluta = meta.subStart >= masterMeta.mediaStart - folga &&
      (!isFinite(masterFim) || meta.subEnd <= masterFim + folga);
    var relativa = meta.subStart >= -folga &&
      (!isFinite(durMaster) || !(durMaster > 0) || meta.subEnd <= durMaster + folga);
    if (absoluta) { origem = masterMeta.mediaStart; base = "master"; }
    else if (relativa) { origem = 0; base = "relativa"; }
  }
  if (!isFinite(origem) && isFinite(meta.mediaStart)) {
    origem = meta.mediaStart; base = "subclip";
  }
  if (!isFinite(origem)) { return null; }
  return { ini: (meta.subStart - origem) / LV_TICKS_POR_S,
    fim: (meta.subEnd - origem) / LV_TICKS_POR_S, base: base,
    mediaStart: meta.mediaStart, mediaEnd: meta.mediaEnd };
}

function _lvJanelaTroca(inS, outS, durAlvo, limites) {
  var pedidoIni = _lvNum(inS), pedidoFim = _lvNum(outS);
  var centro = (pedidoIni + pedidoFim) / 2;
  var dur = _lvNum(durAlvo);
  /* `inS/outS` delimitam o take escolhido, nao apenas sugerem seu centro. Se
     o take e mais curto que o corte, ampliar a janela usando a folga do master
     planta outro trecho da fonte. Nesse caso usamos so o take e preservamos o
     rabo original, como o contrato de overwrite parcial ja promete. */
  var faixaIni = pedidoIni, faixaFim = pedidoFim;
  if (!(faixaFim > faixaIni) && limites) {
    faixaIni = limites.ini; faixaFim = limites.fim;
  }
  if (limites) {
    faixaIni = Math.max(faixaIni, limites.ini);
    faixaFim = Math.min(faixaFim, limites.fim);
  }
  var disponivel = Math.max(0, faixaFim - faixaIni);
  dur = Math.min(dur, disponivel);
  if (!(dur > 0)) { dur = disponivel; }
  var inicio = centro - dur / 2;
  inicio = Math.max(faixaIni, Math.min(faixaFim - dur, inicio));
  return { ini: inicio, fim: inicio + dur, dur: dur };
}

/* O subclipe nasce na grade de quadros da FONTE: com fps diferente do da
   sequencia faltava 1 quadro e o clipe antigo sobrava piscando no fim do corte.
   Mede o clipe ja colocado e completa so esse quadro, sem tocar no vizinho. */
function _lvFecharUltimoQuadro(track, clipe, fimAlvo, frameS) {
  var falta = fimAlvo - clipe.end.seconds;
  if (!(frameS > 0) || falta < frameS * 0.5 || falta > frameS * 1.6) { return false; }
  var fimAtual = clipe.end.seconds, saida = clipe.outPoint.seconds + falta, i, c;
  for (i = track.clips.numItems - 1; i >= 0; i--) {
    c = track.clips[i];
    if (Math.abs(c.start.seconds - fimAtual) < frameS * 0.5 &&
        c.end.seconds <= fimAlvo + frameS * 0.5) { c.remove(false, false); }
    else if (c.start.seconds > fimAtual - frameS * 0.5 &&
        c.start.seconds < fimAlvo - frameS * 0.5) { return false; }
  }
  var tFim = new Time(), tSaida = new Time();
  tFim.seconds = fimAlvo; tSaida.seconds = saida;
  clipe.end = tFim; clipe.outPoint = tSaida;
  return true;
}

function _lvEhBin(item) {
  if (!item) { return false; }
  try {
    if (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) { return true; }
  } catch (e0) {}
  try {
    var t = String(item.type).toUpperCase();
    return t === "BIN" || t === "2";
  } catch (e1) {}
  return false;
}

function _lvSnapshotProjetoNodeIds() {
  var root = null, ids = {}, conclusivo = true;
  try { root = app.project.rootItem; } catch (e0) {}
  if (!root) { return null; }
  function walk(parent, depth) {
    if (!parent || depth > 40) { conclusivo = false; return; }
    var children = null, n = 0;
    try { children = parent.children; n = Number(children.numItems); }
    catch (e1) { conclusivo = false; return; }
    if (!children || !(n >= 0)) { conclusivo = false; return; }
    for (var i = 0; i < n; i++) {
      var child = null, nodeId = "";
      try { child = children[i]; nodeId = String(child.nodeId || ""); }
      catch (e2) { conclusivo = false; continue; }
      if (!child || !nodeId) { conclusivo = false; continue; }
      ids[nodeId] = true;
      if (_lvEhBin(child)) { walk(child, depth + 1); }
    }
  }
  walk(root, 0);
  return conclusivo ? ids : null;
}

function _lvBinPorCaminho(caminho) {
  var atual = null, partes = String(caminho || "").split("/");
  try { atual = app.project.rootItem; } catch (e0) {}
  if (!atual) { return null; }
  for (var p = 0; p < partes.length; p++) {
    var nome = partes[p], achado = null;
    if (!nome) { continue; }
    try {
      for (var i = 0; i < atual.children.numItems; i++) {
        var child = atual.children[i];
        if (_lvEhBin(child) && String(child.name || "") === nome) { achado = child; break; }
      }
    } catch (e1) { return null; }
    if (!achado) { return null; }
    atual = achado;
  }
  return atual;
}

function _lvProjectItemPorNodeId(wanted) {
  var root = null;
  try { root = app.project.rootItem; } catch (e0) {}
  _lvBuscaProjetoInconclusiva = false;
  if (!wanted || !root) { _lvBuscaProjetoInconclusiva = true; return null; }
  function walk(parent, depth) {
    if (!parent || depth > 40) { _lvBuscaProjetoInconclusiva = true; return null; }
    var children = null, n = 0;
    try { children = parent.children; n = Number(children.numItems); }
    catch (e1) { _lvBuscaProjetoInconclusiva = true; return null; }
    if (!children || !(n >= 0)) { _lvBuscaProjetoInconclusiva = true; return null; }
    for (var i = 0; i < n; i++) {
      var child = null, id = "";
      try { child = children[i]; id = String(child.nodeId || ""); }
      catch (e2) { _lvBuscaProjetoInconclusiva = true; continue; }
      if (!child) { _lvBuscaProjetoInconclusiva = true; continue; }
      if (id === wanted) { return child; }
      if (_lvEhBin(child)) {
        var achado = walk(child, depth + 1);
        if (achado) { return achado; }
      }
    }
    return null;
  }
  return walk(root, 0);
}

/* deleteBin() direto não apaga subclipe neste CEP. Move o nodeId exato para
   uma bin inequivocamente temporária, apaga a bin e relê a ausência. */
function _lvDescartarSubclipVideo(item, master) {
  if (!item || item === master) { return false; }
  var root = null, wanted = "";
  try { root = app.project.rootItem; wanted = String(item.nodeId || ""); } catch (e0) {}
  if (!root || !wanted) { return false; }
  var nome = LV_LIXEIRA_SUBCLIP_PREFIX + String(new Date().getTime()) +
    "_" + String(++_lvLixeiraSubclipSeq);
  var lixeira = null;
  try { lixeira = root.createBin(nome); } catch (e1) {}
  if (!lixeira) {
    try {
      for (var i = root.children.numItems - 1; i >= 0; i--) {
        if (_lvEhBin(root.children[i]) && String(root.children[i].name) === nome) {
          lixeira = root.children[i]; break;
        }
      }
    } catch (e2) {}
  }
  if (!lixeira || !_lvEhBin(lixeira)) { return false; }
  try { if (String(lixeira.name) !== nome) { return false; } } catch (e3) { return false; }
  try { item.moveBin(lixeira); } catch (e4) {}
  var moveu = false;
  try {
    for (i = 0; i < lixeira.children.numItems; i++) {
      if (String(lixeira.children[i].nodeId || "") === wanted) { moveu = true; break; }
    }
  } catch (e5) {}
  if (!moveu) {
    try { if (lixeira.children.numItems === 0) { lixeira.deleteBin(); } } catch (e6) {}
    return false;
  }
  try { lixeira.deleteBin(); } catch (e7) {}
  try { $.sleep(20); } catch (e8) {}
  return !_lvProjectItemPorNodeId(wanted) && !_lvBuscaProjetoInconclusiva;
}

function _lvRemoverBinCriadoVazio(caminho) {
  var bin = _lvBinPorCaminho(caminho), nodeId = "";
  if (!bin) { return true; }
  try {
    if (bin.children.numItems !== 0) { return false; }
    nodeId = String(bin.nodeId || "");
  } catch (e0) { return false; }
  if (!nodeId) { return false; }
  try { bin.deleteBin(); } catch (e1) { return false; }
  try { $.sleep(20); } catch (e2) {}
  return !_lvProjectItemPorNodeId(nodeId) && !_lvBuscaProjetoInconclusiva;
}

function _lvRemoverBinCriadoVazioExato(caminho, esperadoNodeId) {
  var wanted = String(esperadoNodeId || ""), bin = null, atual = null;
  if (!wanted) { return false; }
  atual = _lvProjectItemPorNodeId(wanted);
  if (!atual) {
    if (_lvBuscaProjetoInconclusiva) { return false; }
    return !_lvBinPorCaminho(caminho);
  }
  bin = _lvBinPorCaminho(caminho);
  if (!bin) { return false; }
  try {
    if (String(atual.nodeId || "") !== wanted || String(bin.nodeId || "") !== wanted ||
        bin.children.numItems !== 0) { return false; }
    bin.deleteBin();
  } catch (e0) { return false; }
  try { $.sleep(20); } catch (e1) {}
  return !_lvProjectItemPorNodeId(wanted) && !_lvBuscaProjetoInconclusiva;
}

/* prepararMidias roda antes do JSX e pode ter acabado de importar o master.
   Nesse caso _lvAcharOuImportar o enxerga como "já no projeto"; recebemos do
   preparo a posse exata do item/bins para o rollback não deixar resíduo nem
   apagar mídia que já era do editor. */
function _lvAdotarMidiaPreparo(master, importadoStr, binImportadosStr, binDecupagemStr) {
  if (!master || String(importadoStr || "") !== "1") { return; }
  var meta = _livreUltimaMidia || {};
  meta.item = master;
  meta.importadoNestaOperacao = true;
  meta.binImportadosCriadoNestaOperacao = String(binImportadosStr || "") === "1";
  meta.binDecupagemCriadoNestaOperacao = String(binDecupagemStr || "") === "1";
  _livreUltimaMidia = meta;
}

/* O Undo do painel acontece em outra chamada evalScript. A referência JS de
   _livreUltimaMidia não atravessa esse limite com segurança; o recibo precisa
   carregar a identidade exata do master que nasceu nesta operação. */
function _lvMidiaCriadaRecibo(master) {
  var meta = _livreUltimaMidia || {}, mesmoMaster = false;
  if (!master || !meta.importadoNestaOperacao) { return null; }
  try {
    mesmoMaster = meta.item === master ||
      (meta.item && String(meta.item.nodeId || "") === String(master.nodeId || ""));
  } catch (e0) {}
  if (!mesmoMaster) { return null; }
  var nodeId = "", nome = "", caminho = "", binImportadosNodeId = "";
  var binDecupagemNodeId = "", bin = null;
  try {
    nodeId = String(master.nodeId || "");
    nome = String(master.name || "");
    caminho = String(master.getMediaPath() || "");
  } catch (e1) { return null; }
  if (!nodeId || !nome || !caminho) { return null; }
  if (meta.binImportadosCriadoNestaOperacao) {
    bin = _lvBinPorCaminho("DECUPAGEM/IMPORTADOS");
    try { binImportadosNodeId = String(bin && bin.nodeId || ""); } catch (e2) {}
  }
  if (meta.binDecupagemCriadoNestaOperacao) {
    bin = _lvBinPorCaminho("DECUPAGEM");
    try { binDecupagemNodeId = String(bin && bin.nodeId || ""); } catch (e3) {}
  }
  return { nodeId: nodeId, nome: nome, caminho: caminho,
    binImportadosCriado: !!meta.binImportadosCriadoNestaOperacao,
    binImportadosNodeId: binImportadosNodeId,
    binDecupagemCriado: !!meta.binDecupagemCriadoNestaOperacao,
    binDecupagemNodeId: binDecupagemNodeId };
}

function _lvLimparMidiaCriadaRecibo(esperado) {
  if (!esperado) { return { removidos: 0, residuos: 0 }; }
  var nodeId = String(esperado.nodeId || ""), nome = String(esperado.nome || "");
  var caminho = String(esperado.caminho || ""), item = null, removeu = 0;
  if (!nodeId || !nome || !caminho) { return { removidos: 0, residuos: 1 }; }
  item = _lvProjectItemPorNodeId(nodeId);
  if (!item) {
    if (_lvBuscaProjetoInconclusiva) { return { removidos: 0, residuos: 1 }; }
  } else {
    var nomeAtual = "", caminhoAtual = "";
    try {
      nomeAtual = String(item.name || "");
      caminhoAtual = String(item.getMediaPath() || "");
    } catch (e0) { return { removidos: 0, residuos: 1 }; }
    if (nomeAtual !== nome || _lvCanonPath(caminhoAtual) !== _lvCanonPath(caminho)) {
      return { removidos: 0, residuos: 1 };
    }
    if (!_lvDescartarSubclipVideo(item, null)) { return { removidos: 0, residuos: 1 }; }
    removeu++;
  }
  if (esperado.binImportadosCriado === true &&
      !_lvRemoverBinCriadoVazioExato("DECUPAGEM/IMPORTADOS",
        esperado.binImportadosNodeId)) {
    return { removidos: removeu, residuos: 1 };
  }
  if (esperado.binDecupagemCriado === true &&
      !_lvRemoverBinCriadoVazioExato("DECUPAGEM", esperado.binDecupagemNodeId)) {
    return { removidos: removeu, residuos: 1 };
  }
  return { removidos: removeu, residuos: 0 };
}

function _lvLimparFalhaTroca(sub, master) {
  var subId = "", subAtual = null, subJaSaiu = false;
  try { subId = String(sub && sub.nodeId || ""); } catch (eS) {}
  if (subId) {
    subAtual = _lvProjectItemPorNodeId(subId);
    subJaSaiu = !subAtual && !_lvBuscaProjetoInconclusiva;
  }
  var limpouSub = !sub || subJaSaiu || _lvDescartarSubclipVideo(subAtual || sub, master);
  var meta = _livreUltimaMidia || {}, limpouMaster = true, limpouBins = true;
  var mesmoMaster = false;
  try {
    mesmoMaster = meta.item === master ||
      (meta.item && master && String(meta.item.nodeId || "") === String(master.nodeId || ""));
  } catch (e0) {}
  if (meta.importadoNestaOperacao && mesmoMaster) {
    limpouMaster = _lvDescartarSubclipVideo(master, null);
    if (limpouMaster && meta.binImportadosCriadoNestaOperacao) {
      limpouBins = _lvRemoverBinCriadoVazio("DECUPAGEM/IMPORTADOS");
    }
    if (limpouMaster && limpouBins && meta.binDecupagemCriadoNestaOperacao) {
      limpouBins = _lvRemoverBinCriadoVazio("DECUPAGEM");
    }
  }
  return limpouSub && limpouMaster && limpouBins;
}

function _lvCriarSubclipVideo(master, inicio, fim, nome) {
  if (!master || typeof master.createSubClip !== "function" || !(fim > inicio + 0.0005)) {
    return null;
  }
  var t0 = new Time(); t0.seconds = inicio;
  var t1 = new Time(); t1.seconds = fim;
  var sub = null;
  /* Limite duro impede o overwrite de estender para fora do take escolhido. */
  try { sub = master.createSubClip(nome, t0, t1, 1, 1, 0); } catch (eSC) { sub = null; }
  if (!sub || sub === master) {
    _lvDescartarSubclipVideo(sub, master);
    return null;
  }
  return sub;
}

function _lvConfirmarSubclipPlantado(track, sub, startS) {
  var subNode = "", melhor = null, menor = 1e18;
  try { subNode = String(sub.nodeId || ""); } catch (eSN) {}
  try {
    for (var i = 0; i < track.clips.numItems; i++) {
      var cl = track.clips[i], pi = null, mesmo = false;
      try { pi = cl.projectItem; } catch (ePI) {}
      mesmo = pi === sub;
      if (!mesmo && subNode && pi) {
        try { mesmo = String(pi.nodeId || "") === subNode; } catch (eN) {}
      }
      if (!mesmo) { continue; }
      var delta = Math.abs(cl.start.seconds - startS);
      if (delta < menor) { menor = delta; melhor = cl; }
    }
  } catch (e) {}
  return melhor && menor <= 0.05 ? melhor : null;
}

function _lvNorm(s) {
  return String(s || "").toLowerCase()
    .replace(/[\u00e0\u00e1\u00e2\u00e3\u00e4]/g, "a")
    .replace(/[\u00e8\u00e9\u00ea\u00eb]/g, "e")
    .replace(/[\u00ec\u00ed\u00ee\u00ef]/g, "i")
    .replace(/[\u00f2\u00f3\u00f4\u00f5\u00f6]/g, "o")
    .replace(/[\u00f9\u00fa\u00fb\u00fc]/g, "u")
    .replace(/\u00e7/g, "c").replace(/[^a-z0-9]+/g, " ")
    .replace(/^\s+|\s+$/g, "");
}

function _lvCompNome(comp) {
  var matchName = "", displayName = "";
  try { matchName = String(comp.matchName || ""); } catch (eM) {}
  try { displayName = String(comp.displayName || ""); } catch (eD) {}
  return { matchName: matchName, displayName: displayName };
}

function _lvTipoComponente(comp) {
  var cn = _lvCompNome(comp), n = _lvNorm(cn.displayName);
  if (cn.matchName === "AE.ADBE Motion" || n === "motion" || n === "movimento" || n === "movimiento") {
    return "motion";
  }
  if (cn.matchName === "AE.ADBE Opacity" || n === "opacity" || n === "opacidade" || n === "opacidad") {
    return "opacity";
  }
  if (cn.matchName === "AE.ADBE Time Remapping" || n === "time remapping" ||
      n === "remapeamento de tempo" || n === "reasignacion de tiempo") {
    return "time";
  }
  return "effect";
}

function _lvParamVariaNoTempo(param) {
  if (!param) { return true; }
  try {
    if (typeof param.isTimeVarying === "function") { return !!param.isTimeVarying(); }
  } catch (e0) { return true; }
  try {
    if (param.isTimeVarying !== undefined) { return !!param.isTimeVarying; }
  } catch (e1) { return true; }
  return true;
}

function _lvClonarValorSeguro(v, profundidade) {
  if (profundidade > 4) { return { ok: false, valor: null }; }
  if (v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
    return { ok: true, valor: v };
  }
  var ehArray = v instanceof Array;
  try { ehArray = ehArray || Object.prototype.toString.call(v) === "[object Array]"; } catch (eA) {}
  if (!ehArray) { return { ok: false, valor: null }; }
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var filho = _lvClonarValorSeguro(v[i], profundidade + 1);
    if (!filho.ok) { return filho; }
    out.push(filho.valor);
  }
  return { ok: true, valor: out };
}

function _lvValorParametro(param) {
  var valor;
  try { valor = param.getValue(); } catch (eG) { return { ok: false, valor: null }; }
  return _lvClonarValorSeguro(valor, 0);
}

function _lvParametroIntrinsecoSeguro(tipo, nome) {
  if (tipo === "motion") {
    return nome === "position" || nome === "posicao" || nome === "posicion" ||
      nome === "anchor point" || nome === "ponto de ancoragem" || nome === "punto de anclaje" ||
      nome === "scale" || nome === "escala" || nome === "scale width" ||
      nome === "largura da escala" || nome === "dimensionar largura" || nome === "ancho de escala" ||
      nome === "uniform scale" || nome === "escala uniforme" ||
      nome === "dimensionar uniformemente" || nome === "rotation" || nome === "rotacao" ||
      nome === "rotacion" || nome === "anti flicker filter" || nome === "filtro anti tremulacao" ||
      nome === "filtro anti cintilacao" || nome === "filtro antiparpadeo" ||
      nome === "crop left" || nome === "corte a esquerda" || nome === "crop top" ||
      nome === "corte superior" || nome === "crop right" || nome === "corte a direita" ||
      nome === "crop bottom" || nome === "corte inferior";
  }
  if (tipo === "opacity") {
    return nome === "opacity" || nome === "opacidade" || nome === "opacidad" ||
      nome === "blend mode" || nome === "modo de mesclagem" || nome === "modo de fusion";
  }
  return false;
}

function _lvVelocidadeNormal(v) {
  var n = parseFloat(String(v === null || v === undefined ? "" : v).replace(",", "."));
  return !isNaN(n) && (Math.abs(n - 1) <= 0.001 || Math.abs(n - 100) <= 0.01);
}

function _lvEfeitoQE(nome) {
  var fx = null, valido = "";
  try { app.enableQE(); } catch (eE) { return null; }
  try { fx = qe.project.getVideoEffectByName(nome); } catch (eF) { fx = null; }
  if (!fx) { return null; }
  try { valido = String(fx.name || fx.displayName || ""); } catch (eN) {}
  return valido ? fx : null;
}

/* Tenta capturar UM componente inteiro (todos os parametros +, se for
   "effect", a disponibilidade via QE). Devolve {ok:false, motivo} pro
   chamador decidir o que fazer com a falha -- ver _lvCapturarTratamento:
   um "effect" incompativel e PULADO (aviso), um intrinseco (motion/
   opacity) continua abortando o lote inteiro. */
function _lvCapturarComponente(comp, cn, tipo, props, np) {
  var cs = { matchName: cn.matchName, displayName: cn.displayName, tipo: tipo, parametros: [] };
  for (var p = 0; p < np; p++) {
    var param = null, nome = "";
    try { param = props[p]; nome = _lvNorm(param.displayName || ""); } catch (e3) {}
    if (!param || !nome) {
      return { ok: false, motivo: "não consigo copiar um parâmetro de " + (cn.displayName || "tratamento") };
    }
    if (_lvParamVariaNoTempo(param)) {
      return { ok: false, motivo: (cn.displayName || "o tratamento") + " tem keyframe" };
    }
    if (nome.indexOf("mask") >= 0 || nome.indexOf("mascara") >= 0) {
      return { ok: false, motivo: "o corte tem máscara, que não consigo copiar com segurança" };
    }
    if (tipo !== "effect" && !_lvParametroIntrinsecoSeguro(tipo, nome)) {
      return { ok: false, motivo: "não consigo copiar " + (param.displayName || nome) + " de " + cn.displayName };
    }
    if (typeof param.setValue !== "function") {
      return { ok: false, motivo: "não consigo copiar " + (param.displayName || nome) + " de " + cn.displayName };
    }
    var lido = _lvValorParametro(param);
    if (!lido.ok) {
      return { ok: false, motivo: "não consigo copiar " + (param.displayName || nome) + " de " + cn.displayName };
    }
    cs.parametros.push({ index: p, nome: String(param.displayName || ""), norm: nome, valor: lido.valor });
  }
  if (tipo === "effect" && (!cn.displayName || !_lvEfeitoQE(cn.displayName))) {
    return { ok: false, motivo: "não consigo copiar o efeito " + (cn.displayName || cn.matchName || "desconhecido") };
  }
  return { ok: true, cs: cs };
}

/* O overwrite cria outro TrackItem. Antes de plantar, lemos somente valores
   estaticos e gravaveis. Keyframe, mascara, parametro opaco ou efeito que o QE
   nao sabe recriar fecha o gate -- SO pro proprio efeito (achado ao vivo,
   fila de correcoes R5-R8 item 6: clipe com Glow+Bounce+Glitch acumulados,
   Trocar abortava o LOTE INTEIRO so porque "Anomalia digital para VR"
   (VR Digital Glitch) tinha 1 parametro incompativel, mesmo Motion/Opacity/
   Glow/Bounce sendo 100% capturaveis). Um efeito (tipo==="effect") que nao
   da pra copiar com seguranca e PULADO com aviso leigo, nao aborta mais nada
   -- so os intrinsecos obrigatorios (motion/opacity, exigidos por
   _lvReaplicarTratamento via viuMotion/viuOpacity) continuam abortando o
   lote inteiro, por serem mais arriscados de copiar pela metade. */
function _lvCapturarTratamento(clipe) {
  var comps = null, n = 0, snap = { intrinsecos: [], efeitos: [], parametros: 0, avisos: [] };
  try { comps = clipe.components; n = Number(comps.numItems); } catch (e0) {}
  if (!comps || !(n > 0)) {
    return { ok: false, motivo: "não consegui conferir o enquadramento e os efeitos" };
  }
  var viuMotion = false, viuOpacity = false;
  for (var i = 0; i < n; i++) {
    var comp = null;
    try { comp = comps[i]; } catch (e1) {}
    if (!comp) { return { ok: false, motivo: "não consegui conferir um tratamento do corte" }; }
    var cn = _lvCompNome(comp), tipo = _lvTipoComponente(comp);
    var props = null, np = 0;
    try { props = comp.properties; np = Number(props.numItems); } catch (e2) {}
    if (!props || !(np > 0)) {
      if (tipo === "effect") {
        snap.avisos.push("não copiei " + (cn.displayName || "um efeito") + " (sem parâmetro legível)");
        continue;
      }
      return { ok: false, motivo: "não consigo copiar " + (cn.displayName || "um tratamento") };
    }
    if (tipo === "time") {
      var tempoMotivo = "";
      for (var t = 0; t < np; t++) {
        var tp = props[t], tn = "";
        try { tn = _lvNorm(tp.displayName || ""); } catch (eT) {}
        var tv = _lvValorParametro(tp);
        if (_lvParamVariaNoTempo(tp) || (tn !== "speed" && tn !== "velocidade" && tn !== "velocidad") ||
            !tv.ok || !_lvVelocidadeNormal(tv.valor)) {
          tempoMotivo = "o corte tem velocidade ou remapeamento que não consigo copiar";
          break;
        }
      }
      if (tempoMotivo) { return { ok: false, motivo: tempoMotivo }; }
      continue;
    }
    if (tipo === "motion") { viuMotion = true; }
    if (tipo === "opacity") { viuOpacity = true; }
    var capturado = _lvCapturarComponente(comp, cn, tipo, props, np);
    if (!capturado.ok) {
      if (tipo === "effect") { snap.avisos.push(capturado.motivo); continue; }
      return { ok: false, motivo: capturado.motivo };
    }
    snap.parametros += capturado.cs.parametros.length;
    if (tipo === "effect") { snap.efeitos.push(capturado.cs); }
    else { snap.intrinsecos.push(capturado.cs); }
  }
  if (!viuMotion || !viuOpacity) {
    return { ok: false, motivo: "não consegui conferir Movimento e Opacidade do corte" };
  }
  snap.ok = true;
  return snap;
}

function _lvAssinaturaComp(comp) {
  var cn = _lvCompNome(comp);
  return cn.matchName + "\u001f" + _lvNorm(cn.displayName);
}

function _lvSnapshotComponentes(clipe) {
  var out = [], comps = null, n = 0;
  try { comps = clipe.components; n = Number(comps.numItems); } catch (e0) {}
  for (var i = 0; comps && i < n; i++) {
    try { out.push({ ref: comps[i], assinatura: _lvAssinaturaComp(comps[i]) }); } catch (e1) {}
  }
  return out;
}

function _lvComponenteBate(comp, snap) {
  var cn = _lvCompNome(comp);
  return (!!snap.matchName && cn.matchName === snap.matchName) ||
    (!!snap.displayName && _lvNorm(cn.displayName) === _lvNorm(snap.displayName));
}

function _lvComponenteAdicionado(antes, clipe, snap) {
  var depois = _lvSnapshotComponentes(clipe), i, j, achou;
  for (i = 0; i < depois.length; i++) {
    achou = false;
    for (j = 0; j < antes.length; j++) {
      if (depois[i].ref === antes[j].ref) { achou = true; break; }
    }
    if (!achou && _lvComponenteBate(depois[i].ref, snap)) { return depois[i].ref; }
  }
  var contagem = {}, vistos = {};
  for (i = 0; i < antes.length; i++) {
    contagem[antes[i].assinatura] = (contagem[antes[i].assinatura] || 0) + 1;
  }
  for (i = 0; i < depois.length; i++) {
    var sig = depois[i].assinatura;
    vistos[sig] = (vistos[sig] || 0) + 1;
    if (vistos[sig] > (contagem[sig] || 0) && _lvComponenteBate(depois[i].ref, snap)) {
      return depois[i].ref;
    }
  }
  return null;
}

function _lvAcharComponente(clipe, snap) {
  var comps = null, n = 0;
  try { comps = clipe.components; n = Number(comps.numItems); } catch (e0) {}
  for (var i = 0; comps && i < n; i++) {
    try { if (_lvComponenteBate(comps[i], snap)) { return comps[i]; } } catch (e1) {}
  }
  return null;
}

function _lvAcharParametro(comp, snap) {
  var props = null, n = 0;
  try { props = comp.properties; n = Number(props.numItems); } catch (e0) {}
  try {
    if (snap.index >= 0 && snap.index < n && _lvNorm(props[snap.index].displayName || "") === snap.norm) {
      return props[snap.index];
    }
  } catch (e1) {}
  for (var i = 0; props && i < n; i++) {
    try { if (_lvNorm(props[i].displayName || "") === snap.norm) { return props[i]; } } catch (e2) {}
  }
  return null;
}

function _lvValoresIguais(a, b) {
  var aa = a instanceof Array, ba = b instanceof Array;
  try { aa = aa || Object.prototype.toString.call(a) === "[object Array]"; } catch (e0) {}
  try { ba = ba || Object.prototype.toString.call(b) === "[object Array]"; } catch (e1) {}
  if (aa || ba) {
    if (!aa || !ba || a.length !== b.length) { return false; }
    for (var i = 0; i < a.length; i++) { if (!_lvValoresIguais(a[i], b[i])) { return false; } }
    return true;
  }
  if (typeof a === "number" || typeof b === "number") {
    var na = Number(a), nb = Number(b);
    return isFinite(na) && isFinite(nb) && Math.abs(na - nb) <= Math.max(0.001, Math.abs(nb) * 0.001);
  }
  return a === b;
}

function _lvGravarParametro(param, snap) {
  try { param.setValue(snap.valor, true); } catch (e0) {
    try { param.setValue(snap.valor, 1); } catch (e1) { return false; }
  }
  var relido = _lvValorParametro(param);
  return relido.ok && _lvValoresIguais(relido.valor, snap.valor);
}

function _lvAplicarComponente(comp, snap) {
  var mutacoes = 0;
  if (!comp) { return { ok: false, motivo: "o Premiere não recriou " + snap.displayName, mutacoes: mutacoes }; }
  for (var i = 0; i < snap.parametros.length; i++) {
    var ps = snap.parametros[i], param = _lvAcharParametro(comp, ps);
    if (!param || !_lvGravarParametro(param, ps)) {
      return { ok: false, motivo: "o Premiere não manteve " + ps.nome + " de " + snap.displayName,
        mutacoes: mutacoes };
    }
    mutacoes++;
  }
  return { ok: true, mutacoes: mutacoes };
}

function _lvQeSegundos(v) {
  try { if (v.seconds !== undefined) { return Number(v.seconds); } } catch (e0) {}
  try { if (v.ticks !== undefined) { return Number(v.ticks) / LV_TICKS_POR_S; } } catch (e1) {}
  var n = Number(v);
  return isNaN(n) ? NaN : n;
}

function _lvQeClipe(trackIdx, startS) {
  var qseq = null, qtrack = null, fallback = null;
  try { app.enableQE(); qseq = qe.project.getActiveSequence(); qtrack = qseq.getVideoTrackAt(trackIdx); } catch (e0) {}
  if (!qtrack) { return null; }
  var n = 0;
  try { n = Number(qtrack.numItems); } catch (e1) {}
  for (var i = 0; i < n; i++) {
    var qi = null, qs = NaN;
    try { qi = qtrack.getItemAt(i); } catch (e2) {}
    if (!qi) { continue; }
    if (!fallback) { fallback = qi; }
    try { qs = _lvQeSegundos(qi.start); } catch (e3) {}
    if (!isNaN(qs) && Math.abs(qs - startS) <= 0.05) { return qi; }
  }
  return n === 1 ? fallback : null;
}

function _lvReaplicarTratamento(clipe, snap, trackIdx, startS) {
  var total = 0, i, aplicado;
  for (i = 0; i < snap.intrinsecos.length; i++) {
    aplicado = _lvAplicarComponente(_lvAcharComponente(clipe, snap.intrinsecos[i]), snap.intrinsecos[i]);
    total += aplicado.mutacoes || 0;
    if (!aplicado.ok) { aplicado.mutacoes = total; return aplicado; }
  }
  if (snap.efeitos.length) {
    var qclipe = _lvQeClipe(trackIdx, startS);
    if (!qclipe) { return { ok: false, motivo: "o Premiere não abriu os efeitos do novo corte", mutacoes: total }; }
    for (i = 0; i < snap.efeitos.length; i++) {
      var es = snap.efeitos[i], antes = _lvSnapshotComponentes(clipe), fx = _lvEfeitoQE(es.displayName);
      if (!fx) { return { ok: false, motivo: "o efeito " + es.displayName + " deixou de estar disponível", mutacoes: total }; }
      try { qclipe.addVideoEffect(fx); total++; } catch (eA) {
        return { ok: false, motivo: "o Premiere recusou o efeito " + es.displayName, mutacoes: total };
      }
      try { $.sleep(20); } catch (eS) {}
      var novoComp = _lvComponenteAdicionado(antes, clipe, es);
      aplicado = _lvAplicarComponente(novoComp, es);
      total += aplicado.mutacoes || 0;
      if (!aplicado.ok) { aplicado.mutacoes = total; return aplicado; }
    }
  }
  return { ok: true, mutacoes: total, efeitos: snap.efeitos.length };
}

function _lvFonteTrackItem(clipe) {
  var entrada = NaN, saida = NaN;
  try { entrada = Number(clipe.inPoint.seconds); } catch (eI) {}
  try { saida = Number(clipe.outPoint.seconds); } catch (eO) {}
  return { entrada: entrada, saida: saida };
}

/* O Premiere pode expor inPoint/outPoint do TrackItem em duas bases para um
   subclipe: absolutos no master ou relativos ao início do próprio subclipe.
   A identidade do ProjectItem já foi conferida por _lvConfirmarSubclipPlantado;
   aqui validamos a janela sem confundir a base relativa com outro trecho. */
function _lvFonteConfereJanelaSubclip(fonte, janela, tolerancia, janelaSubclip) {
  if (!fonte || !janela || !isFinite(fonte.entrada) || !isFinite(fonte.saida)) { return false; }
  var tol = Math.max(0.001, Number(tolerancia) || 0.02);
  var durFonte = fonte.saida - fonte.entrada;
  if (!(durFonte > 0) || Math.abs(durFonte - janela.dur) > tol) { return false; }
  var absoluta = Math.abs(fonte.entrada - janela.ini) <= tol &&
    Math.abs(fonte.saida - janela.fim) <= tol;
  var metadadosBatem = janelaSubclip &&
    Math.abs(Number(janelaSubclip.ini) - janela.ini) <= tol &&
    Math.abs(Number(janelaSubclip.fim) - janela.fim) <= tol;
  var relativa = metadadosBatem && Math.abs(fonte.entrada) <= tol &&
    Math.abs(fonte.saida - janela.dur) <= tol;
  return absoluta || relativa;
}

function _lvToleranciaFonte(seq) {
  var frame = NaN;
  try { frame = Number(seq.timebase) / LV_TICKS_POR_S; } catch (e0) {}
  /* createSubClip duro encaixa IN/OUT na grade do host. Na 29,97 real, o
     TrackItem pode ficar até quase 1 frame menor que a janela pedida. */
  return isFinite(frame) && frame > 0 ? Math.max(0.001, frame * 1.05) : 0.04;
}

function _lvIdentidadeAlvo(clipe) {
  var nodeId = "", projectNodeId = "";
  try { nodeId = String(clipe.nodeId || ""); } catch (e0) {}
  try { projectNodeId = String(clipe.projectItem.nodeId || ""); } catch (e1) {}
  var fonte = _lvFonteTrackItem(clipe);
  return { ref: clipe, nodeId: nodeId, projectNodeId: projectNodeId,
    sourceIn: fonte.entrada, sourceOut: fonte.saida };
}

function _lvEhAlvoOriginal(clipe, original) {
  if (!clipe) { return false; }
  if (clipe === original.ref) { return true; }
  var atual = _lvIdentidadeAlvo(clipe);
  if (original.nodeId && atual.nodeId === original.nodeId) { return true; }
  return !!original.projectNodeId && atual.projectNodeId === original.projectNodeId &&
    Math.abs(atual.sourceIn - original.sourceIn) <= 0.02 &&
    Math.abs(atual.sourceOut - original.sourceOut) <= 0.02;
}

function _lvDesfazerAteOriginal(seq, trackIdx, startS, original, limite) {
  try { app.enableQE(); } catch (e0) {}
  for (var i = 0; i < Math.max(1, limite); i++) {
    try { qe.project.undo(); } catch (e1) { return false; }
    try { $.sleep(10); } catch (e2) {}
    if (_lvEhAlvoOriginal(_lvClipeEm(seq, trackIdx, startS), original)) { return true; }
  }
  return false;
}

function _lvErroComDesfazer(seq, trackIdx, startS, original, sub, master, limite, motivo, atalhoDesfazer) {
  var desfez = _lvDesfazerAteOriginal(seq, trackIdx, startS, original, limite);
  var limpou = desfez && _lvLimparFalhaTroca(sub, master);
  return "ERRO " + motivo + (desfez && limpou
    ? "; desfiz a troca e o corte voltou como estava, sem item técnico órfão"
    : desfez
      ? "; desfiz a troca, mas não consegui limpar o item técnico — remova-o antes de continuar"
    : "; não consegui desfazer sozinho — use " + atalhoDesfazer + " antes de continuar");
}

/* ------------------------------------------------------------------ TROCAR
   Substitui o clipe (trackIdx, startS) por `orig` cortado em [inS, outS],
   mantendo o inicio da timeline. A janela cresce dentro da midia real; se faltar
   material, overwriteClip cobre so o trecho possivel e deixa o rabo original. */
function livreTrocarClipe(trackStr, startStr, orig, inStr, outStr, nomeStr, atalhoDesfazerStr,
    importadoPreparoStr, binImportadosPreparoStr, binDecupagemPreparoStr) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var trackIdx = parseInt(trackStr, 10);
  var startS = _lvNum(startStr), inS = _lvNum(inStr), outS = _lvNum(outStr);
  var atalhoDesfazer = String(atalhoDesfazerStr || "Ctrl+Z");
  var alvo = _lvClipeEm(seq, trackIdx, startS);
  if (!alvo) { return "ERRO não achei o clipe alvo (a timeline mudou?)"; }
  var tratamento = _lvCapturarTratamento(alvo);
  if (!tratamento.ok) { return "ERRO nada foi alterado: " + tratamento.motivo; }
  var original = _lvIdentidadeAlvo(alvo);
  var durAlvo = alvo.end.seconds - alvo.start.seconds;
  var pit = _lvAcharOuImportar(orig);
  if (!pit) {
    var conferido = _livreUltimaMidia && _livreUltimaMidia.final ?
      _livreUltimaMidia.final : String(orig || "");
    if (_livreUltimaMidia && _livreUltimaMidia.existe) {
      return "ERRO candidato pulado · o arquivo existe, mas o Premiere não conseguiu importar a mídia · " +
        "caminho conferido: " + conferido +
        " · importe no painel Projeto ou use Localizar arquivo";
    }
    return "ERRO candidato pulado · 1 mídia não encontrada · caminho conferido: " +
      conferido + " · use Localizar arquivo";
  }
  _lvAdotarMidiaPreparo(pit, importadoPreparoStr,
    binImportadosPreparoStr, binDecupagemPreparoStr);
  try { app.enableQE(); } catch (eQE) {}
  var undoAntesTroca = _lvUndoIndice();
  try {
    var frameSeq = NaN, fimAlvo = alvo.end.seconds;
    try { frameSeq = Number(seq.timebase) / LV_TICKS_POR_S; } catch (eTB) {}
    var janela = _lvJanelaTroca(inS, outS, durAlvo, _lvLimitesMidia(pit));
    var base = String(orig || "take").replace(/\\/g, "/").split("/").pop().replace(/\.[^.]+$/, "");
    var nomeSub = (nomeStr ? String(nomeStr) : base) + " [DECUPA.VIDEO VIDEO]";
    var sub = _lvCriarSubclipVideo(pit, janela.ini, janela.fim, nomeSub);
    if (!sub) {
      _lvLimparFalhaTroca(null, pit);
      return "ERRO não consegui criar um clipe só de vídeo; timeline preservada";
    }
    var tr = seq.videoTracks[trackIdx];
    try { tr.overwriteClip(sub, startS); }
    catch (eO) {
      try { var tt = new Time(); tt.seconds = startS; tr.overwriteClip(sub, tt); }
      catch (eO2) {
        _lvLimparFalhaTroca(sub, pit);
        return "ERRO não consegui trocar o vídeo; timeline preservada";
      }
    }
    var novoCl = _lvConfirmarSubclipPlantado(tr, sub, startS);
    if (!novoCl) {
      if (_lvEhAlvoOriginal(_lvClipeEm(seq, trackIdx, startS), original)) {
        _lvLimparFalhaTroca(sub, pit);
        return "ERRO o Premiere não confirmou o novo clipe só de vídeo; nada foi alterado";
      }
      return _lvErroComDesfazer(seq, trackIdx, startS, original, sub, pit, 1,
        "o Premiere não confirmou o novo clipe só de vídeo", atalhoDesfazer);
    }
    var fonte = _lvFonteTrackItem(novoCl), tolFonte = _lvToleranciaFonte(seq);
    if (!_lvFonteConfereJanelaSubclip(fonte, janela, tolFonte,
        _lvJanelaSubclipMetadados(sub, pit))) {
      return _lvErroComDesfazer(seq, trackIdx, startS, original, sub, pit, 1,
        "o Premiere plantou outro trecho da fonte", atalhoDesfazer);
    }
    var reaplicado = _lvReaplicarTratamento(novoCl, tratamento, trackIdx, startS);
    if (!reaplicado.ok) {
      return _lvErroComDesfazer(seq, trackIdx, startS, original, sub, pit,
        reaplicado.mutacoes + 2, "não consegui preservar o tratamento: " + reaplicado.motivo,
        atalhoDesfazer);
    }
    if (durAlvo - janela.dur < 0.02) {
      try { _lvFecharUltimoQuadro(tr, novoCl, fimAlvo, frameSeq); } catch (eQuadro) {}
    }
    // nome humano opcional (6º arg): o overwrite volta ao nome do master — a
    // ferramenta Início·Meio·Fim manda "«src» ▸ m:ss.d" pra manter o padrão
    try {
      if (nomeStr) { novoCl.name = String(nomeStr); }
    } catch (eN) {}
    var undoDepoisTroca = _lvUndoIndice(), reciboTroca = null;
    if (undoAntesTroca >= 0 && undoDepoisTroca > undoAntesTroca) {
      reciboTroca = { schema: 1, tipo: "trocar", sequenceID: String(seq.sequenceID || ""),
        antes: undoAntesTroca, depois: undoDepoisTroca,
        limite: Math.min(200, Math.max(4, undoDepoisTroca - undoAntesTroca + 2)),
        track: trackIdx, start: startS,
        original: { nodeId: original.nodeId, projectNodeId: original.projectNodeId,
          sourceIn: original.sourceIn, sourceOut: original.sourceOut },
        criados: [{ nodeId: String(sub.nodeId || ""), nome: String(sub.name || nomeSub) }],
        midiaCriada: _lvMidiaCriadaRecibo(pit) };
    }
    return "OK " + _lvJson({ ok: true, parcial: janela.dur < durAlvo - 0.02,
      trocado_s: Number(janela.dur.toFixed(3)), duracao_corte: Number(durAlvo.toFixed(3)),
      rabo_preservado: janela.dur < durAlvo - 0.02, video_only: true,
      source_in: Number(janela.ini.toFixed(6)), source_out: Number(janela.fim.toFixed(6)),
      tratamento_reaplicado: true, efeitos_reaplicados: reaplicado.efeitos || 0,
      // achado ao vivo (fila de correções R5-R8 item 6): efeito incompatível
      // (ex.: Glitch) agora é PULADO em vez de abortar a troca inteira -- o
      // editor precisa saber o que ficou de fora, não um silêncio.
      avisos: tratamento.avisos || [], undo: reciboTroca });
  } catch (e) { return "ERRO " + e; }
}

/* ------------------------------------------------------------------ COLA NA BATIDA
   Move o clipe (trackIdx, startS) pra começar em alvoS (a batida).
   Mesmo caminho duplo do _moverClip do editar.jsx: move(delta) e, se a versão
   não tiver, start/end graváveis. */
function livreMoverClipe(trackStr, startStr, alvoStr) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var trackIdx = parseInt(trackStr, 10);
  var startS = _lvNum(startStr), alvoS = _lvNum(alvoStr);
  var cl = _lvClipeEm(seq, trackIdx, startS);
  if (!cl) { return "ERRO não achei o corte (a timeline mudou?)"; }
  var durS = cl.end.seconds - cl.start.seconds;
  var delta = alvoS - cl.start.seconds;
  if (Math.abs(delta) < 0.0005) { return "OK já estava na batida"; }
  try {
    try {                                    // caminho 1: move(delta) (PPro 14+)
      cl.move(delta);
    } catch (e1) {                           // caminho 2: start/end graváveis
      var t1 = new Time(); t1.seconds = alvoS;
      var t2 = new Time(); t2.seconds = alvoS + durS;
      if (delta > 0) { cl.end = t2; cl.start = t1; }
      else { cl.start = t1; cl.end = t2; }
    }
    var ms = Math.round(delta * 1000);
    return "OK corte movido " + (ms > 0 ? "+" : "") + ms + "ms pra batida";
  } catch (e) { return "ERRO não consegui mover (track bloqueada?): " + e; }
}

/* Numa montagem os clipes estão encostados: mover só um deles sobrepunha o
   vizinho e abria um buraco atrás. Aqui o PONTO DE CORTE rola — o anterior cresce
   ou encolhe junto, a mídia continua no lugar e nada mais anda. Devolve "" quando
   deu certo, o motivo quando recusa (sem tocar em nada) ou null quando o clipe
   está solto e o movimento simples serve. */
function _lvRolarCorte(seq, trackIdx, cl, alvoS, frameS) {
  var tr = seq.videoTracks[trackIdx], ini = cl.start.seconds, fim = cl.end.seconds;
  var ant = null, prox = null, tol = frameS * 0.5, delta = alvoS - ini;
  for (var i = 0; i < tr.clips.numItems; i++) {
    var c = tr.clips[i];
    if (Math.abs(c.start.seconds - ini) < 0.0005) { continue; }
    if (c.start.seconds < ini && (!ant || c.start.seconds > ant.start.seconds)) { ant = c; }
    if (c.start.seconds > ini && (!prox || c.start.seconds < prox.start.seconds)) { prox = c; }
  }
  var colado = !!ant && ant.end.seconds >= ini - tol;
  var invade = (ant && alvoS < ant.end.seconds - tol) ||
    (prox && (prox.start.seconds <= fim + tol || fim + delta > prox.start.seconds + tol));
  if (!colado && !invade) { return null; }
  if (alvoS > fim - frameS * 1.5 || (colado && alvoS < ant.start.seconds + frameS * 1.5) ||
      (!colado && ant && alvoS < ant.end.seconds - tol)) { return "o clipe ser curto demais"; }
  try {
    if (Math.abs(Number(cl.getSpeed()) - 1) > 0.001 ||
        (colado && Math.abs(Number(ant.getSpeed()) - 1) > 0.001)) { return "a velocidade ter sido alterada"; }
  } catch (eV) {}
  var lim = _lvLimitesMidia(delta < 0 ? cl.projectItem : (colado ? ant.projectItem : null));
  // `duration` de um subclipe é só o pedaço; o OUT do item diz até onde a mídia vai
  try {
    if (lim && delta > 0 && colado) {
      lim = { ini: lim.ini, fim: Math.max(lim.fim, Number(ant.projectItem.getOutPoint().seconds) || 0) };
    }
  } catch (eOut) {}
  if (delta < 0 && lim && cl.inPoint.seconds + delta < lim.ini - 0.0005) { return "faltar mídia sobrando"; }
  if (delta > 0 && colado && lim && ant.outPoint.seconds + delta > lim.fim + 0.0005) {
    return "faltar mídia sobrando";
  }
  function tempo(s) { var t = new Time(); t.seconds = s; return t; }
  function rolarEntrada() {
    var entrada = cl.inPoint.seconds + delta;
    cl.start = tempo(alvoS); cl.inPoint = tempo(entrada);
  }
  function rolarSaida() {
    var saida = ant.outPoint.seconds + delta;
    ant.end = tempo(alvoS); ant.outPoint = tempo(saida);
  }
  // quem encolhe vai primeiro: em nenhum instante os dois se sobrepõem
  if (delta > 0) { rolarEntrada(); if (colado) { rolarSaida(); } }
  else { if (colado) { rolarSaida(); } rolarEntrada(); }
  return "";
}

/* Versão em lote: resolve todos os objetos ANTES de mover, para um clipe que
   chegou ao start antigo do vizinho não trocar a identidade do próximo alvo. */
function livreMoverClipesBatida(planoJson) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var plano = _lvParse(planoJson);
  if (!(plano instanceof Array)) { return "ERRO plano de movimentos inválido"; }
  var refs = [], out = [], frameS = NaN;
  try { frameS = Number(seq.timebase) / LV_TICKS_POR_S; } catch (eFr) {}
  var indice = _lvIndexarVideo(seq);
  for (var i = 0; i < plano.length; i++) {
    var p = plano[i], trackIdx = parseInt(p.track, 10), startS = _lvNum(p.start);
    refs.push({ p: p, track: trackIdx, cl: _lvClipeIndexado(indice, trackIdx, startS) });
  }
  for (var j = 0; j < refs.length; j++) {
    var r = refs[j], cl = r.cl, alvoS = _lvNum(r.p.alvo);
    if (!cl) { out.push({ ok: false, motivo: "a timeline ter mudado" }); continue; }
    var durS = cl.end.seconds - cl.start.seconds;
    var delta = alvoS - cl.start.seconds;
    if (Math.abs(delta) < 0.0005) {
      out.push({ ok: false, motivo: "já estar na batida" }); continue;
    }
    if (_lvTrackBloqueada(seq, r.track)) {
      out.push({ ok: false, motivo: "faixa travada" }); continue;
    }
    try {
      if (frameS > 0) {
        // a batida cai entre dois quadros; o corte só existe em quadro inteiro
        alvoS = Math.round(alvoS / frameS) * frameS;
        delta = alvoS - cl.start.seconds;
        if (Math.abs(delta) < frameS * 0.5) {
          out.push({ ok: false, motivo: "já estar na batida" }); continue;
        }
        var recusa = _lvRolarCorte(seq, r.track, cl, alvoS, frameS);
        if (recusa !== null) {
          out.push(recusa ? { ok: false, motivo: recusa } : { ok: true }); continue;
        }
      }
      try { cl.move(delta); }
      catch (e1) {
        var t1 = new Time(); t1.seconds = alvoS;
        var t2 = new Time(); t2.seconds = alvoS + durS;
        if (delta > 0) { cl.end = t2; cl.start = t1; }
        else { cl.start = t1; cl.end = t2; }
      }
      out.push(Math.abs(cl.start.seconds - alvoS) < 0.0005
        ? { ok: true } : { ok: false, motivo: "o movimento falhou" });
    } catch (e2) { out.push({ ok: false, motivo: "o movimento falhou" }); }
  }
  return "OK " + _lvJson(out);
}

/* ------------------------------------------------------------------ CORTE NA BATIDA
   Lâmina (razor) no instante tS na track de vídeo alvo via QE.
   trackStr = índice da track (vem do painel: a mais alta com clipe sob tS);
   fpsStr = fps REAL da sequência (pro timecode do razor não errar o frame). */
function livreCorteBatida(tStr, trackStr, fpsStr) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var tS = _lvNum(tStr), trackIdx = parseInt(trackStr, 10);
  var fps = _lvNum(fpsStr, 30); if (!(fps > 0)) { fps = 30; }
  // SPIKE: razor via QE (getVideoTrackAt(i).razor(timecode)) — confirmar no host.
  try { app.enableQE(); } catch (e0) {}
  var qseq = null;
  try { qseq = qe.project.getActiveSequence(); } catch (e1) {}
  if (!qseq) { return "ERRO QE indisponível pro corte (SPIKE)"; }
  var tc = _lvSegParaTimecode(tS, fps);
  try {
    var tr = qseq.getVideoTrackAt(trackIdx);
    if (!tr) { return "ERRO track V" + (trackIdx + 1) + " não achada no QE"; }
    tr.razor(tc);
    return "OK lâmina na V" + (trackIdx + 1) + " em " + tS.toFixed(2) + "s";
  } catch (e2) { return "ERRO razor falhou (" + e2 + ")"; }
}

function livreCortarClipesBatida(planoJson) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var plano = _lvParse(planoJson);
  if (!(plano instanceof Array)) { return "ERRO plano de cortes inválido"; }
  try { app.enableQE(); } catch (e0) {}
  var qseq = null;
  try { qseq = qe.project.getActiveSequence(); } catch (e1) {}
  if (!qseq) { return "ERRO QE indisponível pro corte (SPIKE)"; }
  var out = [];
  var indice = _lvIndexarVideo(seq);
  var undoLoteAntes = _lvUndoIndice();
  for (var i = 0; i < plano.length; i++) {
    var p = plano[i], tS = _lvNum(p.t), trackIdx = parseInt(p.track, 10);
    var fps = _lvNum(p.fps, 30); if (!(fps > 0)) { fps = 30; }
    if (trackIdx < 0 || trackIdx >= seq.videoTracks.numTracks) {
      out.push({ ok: false, motivo: "a timeline ter mudado" }); continue;
    }
    if (_lvTrackBloqueada(seq, trackIdx)) {
      out.push({ ok: false, motivo: "faixa travada" }); continue;
    }
    var trVideo = seq.videoTracks[trackIdx];
    var limites = _lvLimitesIndexados(indice, trackIdx, tS);
    if (!limites.dentro) {
      out.push({ ok: false, motivo: limites.naBorda ?
        "já haver corte nessa batida" : "a timeline ter mudado" }); continue;
    }
    var clVideo = _lvClipePlanoIndexado(indice, trackIdx, p.video || {}, tS, fps);
    if (!clVideo) { out.push({ ok: false, motivo: "a timeline ter mudado" }); continue; }
    var qtr = null;
    try { qtr = qseq.getVideoTrackAt(trackIdx); } catch (eQv) { qtr = null; }
    if (!qtr) { out.push({ ok: false, motivo: "a timeline ter mudado" }); continue; }
    var audios = p.audio instanceof Array ? p.audio : [];
    var audioPlan = [], audioFalha = "", audioVistos = {};
    for (var a = 0; a < audios.length; a++) {
      var at = parseInt(audios[a].track, 10);
      if (at < 0 || at >= seq.audioTracks.numTracks) { audioFalha = "a timeline de áudio ter mudado"; break; }
      if (audioVistos[at]) { continue; }
      audioVistos[at] = true;
      if (_lvTrackAudioBloqueada(seq, at)) { audioFalha = "faixa de áudio travada"; break; }
      var trAudio = seq.audioTracks[at];
      if (!_lvClipeDoPlano(trAudio, audios[a], tS, fps)) {
        audioFalha = "o áudio linkado ter mudado"; break;
      }
      var qta = null;
      try { qta = qseq.getAudioTrackAt(at); } catch (eQa) { qta = null; }
      if (!qta) { audioFalha = "a faixa de áudio não estar disponível"; break; }
      audioPlan.push({ track: at, dom: trAudio, qe: qta });
    }
    if (audioFalha) { out.push({ ok: false, motivo: audioFalha }); continue; }
    var undoAntes = _lvUndoIndice(), mutacoes = 0, erroCorte = "";
    try {
      var tc = _lvSegParaTimecode(tS, fps);
      qtr.razor(tc); mutacoes++;
      for (var q = 0; q < audioPlan.length; q++) {
        audioPlan[q].qe.razor(tc); mutacoes++;
      }
      if (!_lvTemBordaTrack(trVideo, tS, fps)) { erroCorte = "o corte de vídeo não aparecer"; }
      for (var v = 0; !erroCorte && v < audioPlan.length; v++) {
        if (!_lvTemBordaTrack(audioPlan[v].dom, tS, fps)) {
          erroCorte = "o corte do áudio linkado não aparecer";
        }
      }
    } catch (e2) { erroCorte = "o corte falhou"; }
    if (erroCorte) {
      var desfez = mutacoes > 0 && _lvDesfazerAteIndice(undoAntes, mutacoes + 1);
      out.push({ ok: false, motivo: erroCorte + (desfez ? "; desfiz a parte que entrou" :
        "; não consegui desfazer a parte que entrou") });
    } else {
      var faixasAudio = [];
      for (var fa = 0; fa < audioPlan.length; fa++) { faixasAudio.push(audioPlan[fa].track); }
      out.push({ ok: true, track: trackIdx, audio: faixasAudio, t: tS });
    }
  }
  var undoLoteDepois = _lvUndoIndice(), temSucesso = false;
  for (var s = 0; s < out.length; s++) {
    if (out[s] && out[s].ok) { temSucesso = true; break; }
  }
  if (temSucesso && undoLoteAntes >= 0 && undoLoteDepois > undoLoteAntes) {
    var recibo = { schema: 1, tipo: "corte-batida",
      sequenceID: String(seq.sequenceID || ""), antes: undoLoteAntes,
      depois: undoLoteDepois,
      limite: Math.min(200, Math.max(4, undoLoteDepois - undoLoteAntes + 2)) };
    for (s = 0; s < out.length; s++) {
      if (out[s] && out[s].ok) { out[s].undo = recibo; }
    }
  }
  return "OK " + _lvJson(out);
}

function livreDesfazerOperacao(reciboJson) {
  var recibo = _lvParse(reciboJson);
  var tipo = recibo ? String(recibo.tipo || "") : "";
  if (!recibo || (tipo !== "corte-batida" && tipo !== "trocar")) {
    return "ERRO recibo de Desfazer inválido; nada foi alterado";
  }
  var seq = _lvSeq();
  if (!seq || String(seq.sequenceID || "") !== String(recibo.sequenceID || "")) {
    return "ERRO a timeline mudou; nada foi desfeito";
  }
  var antes = Number(recibo.antes), depois = Number(recibo.depois);
  var atual = _lvUndoIndice();
  if (!(antes >= 0) || !(depois > antes) || atual !== depois) {
    return "ERRO o histórico mudou depois do corte; nada foi desfeito";
  }
  var passos = depois - antes;
  if (!_lvDesfazerAteIndice(antes,
      Math.min(200, Math.max(passos + 2, Number(recibo.limite) || 0)))) {
    return "ERRO o Premiere não voltou ao ponto anterior; pare e confira a timeline";
  }
  if (tipo === "corte-batida") {
    return "OK " + _lvJson({ passos: passos, removidos: 0, residuos: 0 });
  }
  var trackIdx = parseInt(recibo.track, 10), startS = Number(recibo.start);
  if (!(trackIdx >= 0) || !isFinite(startS) ||
      !_lvEhAlvoOriginal(_lvClipeEm(seq, trackIdx, startS), recibo.original || {})) {
    return "ERRO o histórico voltou, mas o corte original não foi confirmado; confira a timeline";
  }
  var criadosEhArray = recibo.criados instanceof Array;
  try { criadosEhArray = criadosEhArray ||
    Object.prototype.toString.call(recibo.criados) === "[object Array]"; } catch (eA) {}
  var criados = criadosEhArray ? recibo.criados : [];
  var removidos = 0, residuos = 0;
  for (var i = 0; i < criados.length; i++) {
    var esperado = criados[i] || {}, nodeId = String(esperado.nodeId || "");
    if (!nodeId) { residuos++; continue; }
    var item = _lvProjectItemPorNodeId(nodeId);
    if (!item) {
      if (_lvBuscaProjetoInconclusiva) { residuos++; }
      continue;
    }
    var nomeAtual = "";
    try { nomeAtual = String(item.name || ""); } catch (eN) {}
    if (!esperado.nome || nomeAtual !== String(esperado.nome)) { residuos++; continue; }
    if (_lvDescartarSubclipVideo(item, null)) { removidos++; }
    else { residuos++; }
  }
  if (residuos === 0) {
    var limpezaMidia = _lvLimparMidiaCriadaRecibo(recibo.midiaCriada);
    removidos += limpezaMidia.removidos;
    residuos += limpezaMidia.residuos;
  }
  if (residuos > 0) {
    return "ERRO timeline anterior de volta, mas ficou " + residuos +
      " item técnico; remova-o antes de continuar";
  }
  return "OK " + _lvJson({ passos: passos, removidos: removidos, residuos: 0 });
}

/* ------------------------------------------------------------------ DECUPAR SELEÇÃO (F4)
   Corta a PRÓPRIA timeline no local: razor nas bordas do take + label de cor por
   pilha + desabilita o descartado. Regra sagrada: nada é apagado — só corta,
   pinta e DESABILITA (Ctrl+Z desfaz tudo; razor/label/move são operações do spike). */

/* mapa pilha -> índice de label do Premiere (0-15; nomes variam por versão —
   escolhidos pra contrastar: ouro=laranja, variação=teal, dúvida=lilás, lixo=vermelho) */
var LV_LABEL_PILHA = { ouro: 7, variacao: 2, duvida: 3, lixo: 6 };

function _lvJson(o) {
  if (o === null || o === undefined) { return "null"; }
  if (typeof o === "number" || typeof o === "boolean") { return String(o); }
  if (typeof o === "string") { return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"'; }
  if (o instanceof Array) { var a = []; for (var i = 0; i < o.length; i++) { a.push(_lvJson(o[i])); } return "[" + a.join(",") + "]"; }
  var p = []; for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _lvJson(o[k])); } } return "{" + p.join(",") + "}";
}

/* P1-A — a captura da seleção e a revalidação ficam separadas da edição.
   O commit editorial futuro recebe este retrato e PRECISA chamar
   livreDecupSelRevalidar antes de mudar a timeline. */
function _lvDecupTicks(tempo) {
  try {
    var ticks = String(tempo && tempo.ticks !== undefined ? tempo.ticks : "");
    return /^-?[0-9]+$/.test(ticks) ? ticks : "";
  } catch (e) { return ""; }
}

function _lvDecupFingerprint(cl, track) {
  var orig = "", id = "", itemId = "";
  try { orig = String(cl.projectItem.getMediaPath() || ""); } catch (eM) {}
  try { id = String(cl.projectItem.nodeId || ""); } catch (eI) {}
  try { itemId = String(cl.nodeId || ""); } catch (eT) {}
  var timelineInTicks = _lvDecupTicks(cl.start), timelineOutTicks = _lvDecupTicks(cl.end);
  var mediaInTicks = _lvDecupTicks(cl.inPoint), mediaOutTicks = _lvDecupTicks(cl.outPoint);
  if (!orig || !id || !itemId || !timelineInTicks || !timelineOutTicks || !mediaInTicks || !mediaOutTicks) {
    return null;
  }
  return { track: track, timelineInTicks: timelineInTicks, timelineOutTicks: timelineOutTicks,
    mediaInTicks: mediaInTicks, mediaOutTicks: mediaOutTicks, orig: orig, id: id, itemId: itemId };
}

function _lvDecupSequenciaPorGuid(guid) {
  var sequencias = null;
  try { sequencias = app.project.sequences; } catch (eS) { return null; }
  var total = 0;
  try { total = sequencias.numSequences; } catch (eN) { try { total = sequencias.numItems; } catch (eN2) {} }
  for (var i = 0; i < total; i++) {
    try { if (String(sequencias[i].sequenceID || "") === String(guid)) { return sequencias[i]; } } catch (eI) {}
  }
  return null;
}

function _lvDecupFingerprintIgual(esperado, atual) {
  if (!esperado || !atual) { return false; }
  return Number(esperado.track) === Number(atual.track) &&
    String(esperado.timelineInTicks) === String(atual.timelineInTicks) &&
    String(esperado.timelineOutTicks) === String(atual.timelineOutTicks) &&
    String(esperado.mediaInTicks) === String(atual.mediaInTicks) &&
    String(esperado.mediaOutTicks) === String(atual.mediaOutTicks) &&
    String(esperado.orig) === String(atual.orig) && String(esperado.id) === String(atual.id) &&
    String(esperado.itemId) === String(atual.itemId);
}

function _lvDecupErroMudou(motivo) {
  return "ERRO a seleção mudou" + (motivo ? " (" + motivo + ")" : "") +
    "; a timeline não foi alterada";
}

/* Confere o retrato contra a sequência original, encontrada pelo GUID — nunca
   pela sequência ativa. Não seleciona, não corta e não cria nenhum artefato. */
function livreDecupSelRevalidar(capturaJson) {
  var captura = _lvParse(capturaJson);
  if (!captura || Number(captura.schema) !== 1 || !captura.sequenceGuid || !captura.clips ||
      typeof captura.clips.length !== "number" || !captura.clips.length) { return _lvDecupErroMudou("captura inválida"); }
  var seq = _lvDecupSequenciaPorGuid(captura.sequenceGuid);
  if (!seq) { return _lvDecupErroMudou("a sequência original não foi encontrada"); }
  for (var i = 0; i < captura.clips.length; i++) {
    var esperado = captura.clips[i] && captura.clips[i].fingerprint;
    if (!esperado) { return _lvDecupErroMudou("impressão digital ausente"); }
    var track = parseInt(esperado.track, 10), achou = false;
    try {
      var clips = seq.videoTracks[track].clips;
      for (var c = 0; c < clips.numItems; c++) {
        if (_lvDecupFingerprintIgual(esperado, _lvDecupFingerprint(clips[c], track))) { achou = true; break; }
      }
    } catch (eC) {}
    if (!achou) { return _lvDecupErroMudou("o clipe " + (i + 1) + " é diferente"); }
  }
  return "OK " + _lvJson({ ok: true, sequenceGuid: String(captura.sequenceGuid), clips: captura.clips.length });
}

/* Lê a SELEÇÃO da sequência ativa -> JSON com GUID e impressão digital exata.
   srcIn/srcOut em segundos da MÍDIA (pra casar com os takes do pipeline);
   t0/t1 em segundos da TIMELINE (pra cortar no lugar certo). */
function livreDecupSelPreparar() {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var sequenceGuid = "";
  try { sequenceGuid = String(seq.sequenceID || ""); } catch (eG) {}
  if (!sequenceGuid) { return "ERRO não consegui identificar a sequência selecionada"; }
  var fps = 30;
  var frameTicks = "";
  try {
    frameTicks = String(seq.getSettings().videoFrameRate.ticks || "");
    fps = LV_TICKS_POR_S / parseFloat(frameTicks);
  } catch (eF) {}
  var clips = [];
  try {
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var tr = seq.videoTracks[t];
      for (var c = 0; c < tr.clips.numItems; c++) {
        var cl = tr.clips[c];
        var sel = false; try { sel = cl.isSelected(); } catch (eS) {}
        if (!sel) { continue; }
        var orig = ""; try { orig = String(cl.projectItem.getMediaPath() || ""); } catch (eM) {}
        if (!orig) { continue; }
        var fingerprint = _lvDecupFingerprint(cl, t);
        if (!fingerprint) { return "ERRO não consegui identificar um clipe selecionado; a timeline não foi alterada"; }
        var proxy = "";
        try {
          if (cl.projectItem.hasProxy && cl.projectItem.hasProxy()) {
            var pp = cl.projectItem.getProxyPath();
            if (pp && pp !== 0 && String(pp) !== "0") { proxy = String(pp); }
          }
        } catch (eP) {}
        if (!proxy) { proxy = _lvProxyCompartilhado(orig); }
        clips.push({ orig: orig, proxy: proxy, id: fingerprint.id, itemId: fingerprint.itemId, fingerprint: fingerprint,
                     srcIn: cl.inPoint.seconds, srcOut: cl.outPoint.seconds,
                     t0: cl.start.seconds, t1: cl.end.seconds, track: t });
      }
    }
  } catch (eT) { return "ERRO lendo a seleção: " + eT; }
  if (!clips.length) { return "ERRO selecione 1+ clipes de vídeo na timeline"; }
  return "OK " + _lvJson({ schema: 1, sequenceGuid: sequenceGuid, sequenceName: String(seq.name || ""),
    fps: Math.round(fps * 1000) / 1000, frameTicks: frameTicks, clips: clips });
}

/* ------------------------------------------------------------------ SPEED RAMP
   O DOM do Premiere nao expoe Time Remapping. A sequencia e exportada em FCP
   XML, o painel gera um clipe temporario video-only e o helper UXP clona o
   TrackItem real no mesmo lugar. Nao cria nest e nunca toca nas tracks de audio. */
/* Exporta SO os clipes selecionados. Exportar a sequencia ativa inteira fazia
   o Premiere gravar "Resultados da conversao de FCP <hora>.txt" com efeitos de
   OUTROS clipes (Estabilizador, Dehancer, Transformar, volume de audio) e abrir
   o dialogo "Relatorios de traducao" a cada rodada — e a ponte desistia em 20 s
   se o OK demorava (medido 02/09). Receita provada ao vivo: Sequence.clone()
   (efeitos intactos), poda de tudo que nao e alvo (video e audio, sem ripple),
   export do clone, clone fechado e apagado, original de volta como ativa.
   Se o clone ou a poda falharem, cai no export da sequencia inteira (o
   comportamento antigo, com o dialogo) e diz isso em `modo`. */
function _lvRampExportarSoSelecao(seq, clips, xmlPath) {
  var origId = String(seq.sequenceID || "");
  var antes = {}, i, q, clone = null, removidos = 0, modo = "clone", erro = "", ok = false;
  function alvo(t, cl) {
    for (var k = 0; k < clips.length; k++) {
      if (clips[k].track === t && Math.abs(clips[k].start - cl.start.seconds) < 0.02) { return true; }
    }
    return false;
  }
  function fechar() {
    if (!clone) { return; }
    try { clone.close(); } catch (e1) {}
    try { app.project.deleteSequence(clone); } catch (e2) {}
    try { app.project.openSequence(origId); } catch (e3) {}
    clone = null;
  }
  try {
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      antes[String(app.project.sequences[i].sequenceID)] = 1;
    }
    seq.clone();
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      q = app.project.sequences[i];
      if (!antes[String(q.sequenceID)]) { clone = q; }
    }
  } catch (eC) { clone = null; }
  if (clone) {
    try {
      for (var tv = 0; tv < clone.videoTracks.numTracks; tv++) {
        var trv = clone.videoTracks[tv];
        for (var cv = trv.clips.numItems - 1; cv >= 0; cv--) {
          var clv = trv.clips[cv];
          if (alvo(tv, clv)) { continue; }
          clv.remove(false, false); removidos++;
        }
      }
      for (var ta = 0; ta < clone.audioTracks.numTracks; ta++) {
        var tra = clone.audioTracks[ta];
        for (var ca = tra.clips.numItems - 1; ca >= 0; ca--) { tra.clips[ca].remove(false, false); removidos++; }
      }
    } catch (eP) { fechar(); removidos = 0; }
  }
  if (!clone) { modo = "sequencia"; }
  try {
    // O exportador legado recusa caminhos com "/" no Windows e reporta
    // falsamente "sem permissao". File.fsName entrega o formato nativo.
    var xmlFile = new File(String(xmlPath));
    ok = !!(clone || seq).exportAsFinalCutProXML(xmlFile.fsName);
  } catch (eX) { erro = "nao consegui exportar o XML temporario: " + eX; }
  fechar();
  if (!erro && !ok) { erro = "o Premiere recusou o XML temporario"; }
  return { erro: erro, modo: modo, removidos: removidos };
}

function livreRampPreparar(xmlPath) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequencia ativa"; }
  if (/^VIBE_(RAMP_TMP|SPIKE_SPEED_RAMP|SPEED_RAMP_TMP)/i.test(String(seq.name || ""))) {
    return "ERRO abra a sequencia original antes de aplicar a rampa";
  }
  _lvRampLimparSequenciasTemp(String(seq.sequenceID || ""));
  var fps = 30;
  try { fps = LV_TICKS_POR_S / parseFloat(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
  var clips = [];
  try {
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var tr = seq.videoTracks[t];
      var bloqueada = false; try { bloqueada = tr.isLocked(); } catch (eL) {}
      for (var c = 0; c < tr.clips.numItems; c++) {
        var cl = tr.clips[c], sel = false;
        try { sel = cl.isSelected(); } catch (eS) {}
        if (!sel) { continue; }
        if (bloqueada) { return "ERRO destrave a V" + (t + 1) + " antes de aplicar a rampa"; }
        try {
          for (var x = 0; x < tr.transitions.numItems; x++) {
            var tx = tr.transitions[x];
            if (Math.abs(tx.start.seconds - cl.start.seconds) < 0.05 ||
                Math.abs(tx.end.seconds - cl.end.seconds) < 0.05 ||
                (tx.start.seconds < cl.end.seconds && tx.end.seconds > cl.start.seconds)) {
              return "ERRO " + String(cl.name || "clipe") +
                " tem transicao na borda; remova a transicao, aplique a rampa e recoloque";
            }
          }
        } catch (eTr) {}
        var path = ""; try { path = String(cl.projectItem.getMediaPath() || ""); } catch (eP) {}
        if (!path) { continue; }
        clips.push({ track: t, start: cl.start.seconds, end: cl.end.seconds,
                     name: String(cl.name || "clipe"), path: path });
      }
    }
  } catch (eC) { return "ERRO lendo a selecao: " + eC; }
  if (!clips.length) { return "ERRO selecione 1+ clipes de video na timeline"; }
  var origId = String(seq.sequenceID || ""), origNome = String(seq.name || "");
  var exp = _lvRampExportarSoSelecao(seq, clips, xmlPath);
  if (exp.erro) { return "ERRO " + exp.erro; }
  // sequenceID e SEMPRE o da original: o helper UXP clona a rampa de volta
  // para ela, e o clone ja morreu aqui dentro.
  return "OK " + _lvJson({ sequenceID: origId, name: origNome,
                           fps: Math.round(fps * 1000) / 1000, clips: clips,
                           exportado: exp.modo, podados: exp.removidos });
}

function _lvRampSeqPorNome(nome) {
  for (var i = app.project.sequences.numSequences - 1; i >= 0; i--) {
    try { if (String(app.project.sequences[i].name) === String(nome)) { return app.project.sequences[i]; } } catch (e) {}
  }
  return null;
}

function _lvRampSeqPorId(id) {
  for (var i = 0; i < app.project.sequences.numSequences; i++) {
    try { if (String(app.project.sequences[i].sequenceID) === String(id)) { return app.project.sequences[i]; } } catch (e) {}
  }
  return null;
}

function _lvRampLimparSequenciasTemp(protegerId) {
  var removidas = 0;
  try {
    for (var i = app.project.sequences.numSequences - 1; i >= 0; i--) {
      var seq = app.project.sequences[i];
      if (String(seq.sequenceID || "") === String(protegerId || "")) { continue; }
      if (!/^VIBE_RAMP_TMP_/i.test(String(seq.name || ""))) { continue; }
      try { seq.close(); } catch (eC) {}
      try { if (app.project.deleteSequence(seq)) { removidas++; } } catch (eD) {}
    }
  } catch (e) {}
  return removidas;
}

function _lvRampAbrir(seq) {
  if (!seq) { return; }
  try { app.project.activeSequence = seq; } catch (eA) {}
  try { app.project.openSequence(String(seq.sequenceID)); } catch (eO) {}
}

function _lvRampDesselecionar(seq) {
  var t, c;
  try {
    for (t = 0; t < seq.videoTracks.numTracks; t++)
      for (c = 0; c < seq.videoTracks[t].clips.numItems; c++) seq.videoTracks[t].clips[c].setSelected(0, 0);
    for (t = 0; t < seq.audioTracks.numTracks; t++)
      for (c = 0; c < seq.audioTracks[t].clips.numItems; c++) seq.audioTracks[t].clips[c].setSelected(0, 0);
  } catch (e) {}
}

function _lvRampComponentes(cl) {
  var out = [];
  try {
    for (var i = 0; i < cl.components.numItems; i++) {
      var c = cl.components[i], nome = "";
      try { nome = String(c.matchName || ""); } catch (eM) {}
      if (!nome) { try { nome = String(c.displayName || ""); } catch (eD) {} }
      out.push(nome);
    }
  } catch (e) {}
  return out.join("|");
}

/* ---8<--- importarOrganizado (copia canonica; nao edite so uma) ---8<--- */
/* Importa SEMPRE dentro de uma bin — nunca solto na raiz do projeto do cliente,
   que e' o espaco de trabalho DELE e nao a nossa area de despejo.
   binCaminho aceita caminho com "/" ("DECUPAGEM/IMPORTADOS") e cria o que faltar.
   Devolve o booleano do importFiles; false se a bin nao saiu — nunca desiste pra
   raiz calado (regra da casa: nada de sucesso falso).
   Cada $.evalFile carrega SO um arquivo (ver cabecalho do livre.jsx), entao este
   bloco vive copiado nos consumidores; brain/tests/test_import_nunca_na_raiz.py
   exige que as copias sejam identicas. */
function importarOrganizado(arqs, binCaminho, suprimirUI, numeradas) {
    if (!arqs || !arqs.length) { return false; }
    var atual = app.project.rootItem;
    var partes = String(binCaminho || "DECUPA.VIDEO ▸ IMPORTADOS").split("/");
    for (var p = 0; p < partes.length; p++) {
        var nome = partes[p], achado = null;
        if (!nome) { continue; }
        try {
            for (var c = 0; c < atual.children.numItems; c++) {
                var ch = atual.children[c], ehBin = false;
                // homonimo que NAO e' bin nao conta (fix(revisao) B6 do coletar.jsx)
                try {
                    ehBin = (typeof ProjectItemType !== "undefined") ?
                        (ch.type === ProjectItemType.BIN) :
                        !!(ch.children && ch.children.numItems >= 0 && !ch.getMediaPath());
                } catch (eTipo) { ehBin = false; }
                if (ehBin && String(ch.name) === nome) { achado = ch; break; }
            }
        } catch (eFilhos) {}
        if (!achado) { try { achado = atual.createBin(nome); } catch (eBin) { achado = null; } }
        if (!achado) { return false; }
        atual = achado;
    }
    try { return !!app.project.importFiles(arqs, suprimirUI, atual, numeradas); }
    catch (eImp) { return false; }
}
/* ---8<--- fim importarOrganizado ---8<--- */

/* Fases para o CEP transferir o TrackItem por Ctrl+C/Ctrl+V. O Premiere 26 nao
   expoe app.executeCommand; o painel envia os atalhos entre estas chamadas. */
function livreRampFontePreparar(xmlPath, tempName, trackStr, originalSeqId, startStr) {
  var trackIdx = parseInt(trackStr, 10), temp = null;
  try {
    // Resíduo de uma rodada interrompida não pode contaminar o clipboard.
    for (var s = app.project.sequences.numSequences - 1; s >= 0; s--) {
      var velha = app.project.sequences[s];
      try {
        if (String(velha.name).indexOf("VIBE_RAMP_TMP_") === 0) {
          velha.close(); app.project.deleteSequence(velha);
        }
      } catch (eL) {}
    }
    // o XML temporario da rampa nao suja a raiz do projeto do cliente: entra numa
    // bin propria, junto com o residuo que a limpeza acima ja varre por nome.
    if (!importarOrganizado([String(xmlPath)], "DECUPA.VIDEO ▸ TEMPORARIOS", true, false)) {
      return "ERRO nao consegui importar o clipe rampado";
    }
    temp = _lvRampSeqPorNome(tempName);
    if (!temp) { return "ERRO o XML entrou sem a sequencia temporaria"; }
    _lvRampAbrir(temp);
    if (trackIdx < 0 || trackIdx >= temp.videoTracks.numTracks || !temp.videoTracks[trackIdx].clips.numItems) {
      return "ERRO o clipe temporario nao caiu na V" + (trackIdx + 1);
    }
    _lvRampDesselecionar(temp);
    var fonte = temp.videoTracks[trackIdx].clips[0];
    var original = _lvRampSeqPorId(originalSeqId), alvo = original ? _lvClipeEm(original, trackIdx, _lvNum(startStr)) : null;
    if (alvo && _lvRampComponentes(alvo) !== _lvRampComponentes(fonte)) {
      var originalFx = _lvRampComponentes(alvo), tempFx = _lvRampComponentes(fonte);
      temp.close(); app.project.deleteSequence(temp);
      try { _lvRampAbrir(original); } catch (eOpen) {}
      return "ERRO os efeitos do clipe nao sobreviveriam ao XML (original: " + originalFx +
        "; temporario: " + tempFx + ")";
    }
    // Deixa uma unica aba Timeline disponivel: Shift+3 nao pode ciclar de volta
    // para a sequencia original e copiar o TrackItem errado.
    try { if (original) { original.close(); } } catch (eCloseOrig) {}
    _lvRampAbrir(temp);
    _lvRampDesselecionar(temp);
    var token = "{" + String(tempName) + "}";
    try {
      if (String(fonte.name).indexOf(token) < 0) { fonte.name = String(fonte.name) + " " + token; }
    }
    catch (eN) { return "ERRO nao consegui identificar o clipe temporario"; }
    fonte.setSelected(1, 1);
    return "OK " + _lvJson({ tempSequenceID: String(temp.sequenceID), track: trackIdx, token: token });
  } catch (e) { return "ERRO preparando o clipe rampado: " + e; }
}

function livreRampFonteRearmar(tempSeqId, trackStr, token) {
  var temp = _lvRampSeqPorId(tempSeqId), trackIdx = parseInt(trackStr, 10);
  if (!temp) { return "ERRO a sequencia temporaria sumiu antes de Copiar"; }
  try {
    // openSequence nao traz uma aba ja aberta para frente em todos os layouts.
    // Fechar/reabrir apenas o alvo garante que o atalho aja na Timeline certa.
    try { temp.close(); } catch (eClose) {}
    _lvRampAbrir(temp);
    _lvRampDesselecionar(temp);
    if (trackIdx < 0 || trackIdx >= temp.videoTracks.numTracks) {
      return "ERRO a faixa temporaria mudou antes de Copiar";
    }
    var fonte = null, tr = temp.videoTracks[trackIdx];
    for (var c = 0; c < tr.clips.numItems; c++) {
      if (String(tr.clips[c].name).indexOf(String(token)) >= 0) { fonte = tr.clips[c]; break; }
    }
    if (!fonte) { return "ERRO nao achei o clipe temporario antes de Copiar"; }
    fonte.setSelected(1, 1);
    return "OK " + _lvJson({ ready: true, token: String(token) });
  } catch (e) { return "ERRO rearmando o clipe para Copiar: " + e; }
}

function livreRampFonteConfirmar(tempSeqId, trackStr, token) {
  var temp = _lvRampSeqPorId(tempSeqId), trackIdx = parseInt(trackStr, 10);
  if (!temp) { return "ERRO a sequencia temporaria sumiu antes de Copiar"; }
  try {
    var ativa = app.project.activeSequence;
    if (!ativa || String(ativa.sequenceID) !== String(temp.sequenceID)) {
      return "ERRO o Premiere tirou o foco da sequencia temporaria antes de Copiar";
    }
    if (trackIdx < 0 || trackIdx >= temp.videoTracks.numTracks) {
      return "ERRO a faixa temporaria mudou antes de Copiar";
    }
    var fonte = null, tr = temp.videoTracks[trackIdx];
    for (var c = 0; c < tr.clips.numItems; c++) {
      if (String(tr.clips[c].name).indexOf(String(token)) >= 0) { fonte = tr.clips[c]; break; }
    }
    var selecionado = false;
    try { selecionado = !!(fonte && fonte.isSelected()); } catch (eS) {}
    if (!fonte || !selecionado) {
      return "ERRO o atalho Copiar perdeu a selecao do clipe; nada foi alterado";
    }
    return "OK " + _lvJson({ copied: true, token: String(token) });
  } catch (e) { return "ERRO conferindo o atalho Copiar: " + e; }
}

function livreRampDestinoPreparar(originalSeqId, trackStr, startStr) {
  var original = _lvRampSeqPorId(originalSeqId);
  if (!original) { return "ERRO a sequencia original mudou ou foi fechada"; }
  var trackIdx = parseInt(trackStr, 10), startS = _lvNum(startStr);
  try {
    // Depois do Ctrl+C, fecha as abas temporarias sem apagar as sequencias.
    // Assim Shift+3 so pode focar o destino correto antes do Ctrl+V.
    for (var s = 0; s < app.project.sequences.numSequences; s++) {
      var aberta = app.project.sequences[s];
      try { if (String(aberta.name).indexOf("VIBE_RAMP_TMP_") === 0) { aberta.close(); } } catch (eCloseTmp) {}
    }
    try { original.close(); } catch (eCloseOrig) {}
    _lvRampAbrir(original);
    _lvRampDesselecionar(original);
    var pos = new Time(); pos.seconds = startS;
    original.setPlayerPosition(String(pos.ticks));
    var alvo = _lvClipeEm(original, trackIdx, startS), originalNodeId = "";
    try { if (alvo) { originalNodeId = String(alvo.nodeId || ""); } } catch (eNode) {}
    var undoBefore = -1;
    try { app.enableQE(); undoBefore = qe.project.undoStackIndex(); } catch (eU) {}
    return "OK " + _lvJson({ track: trackIdx, start: startS, undoBefore: undoBefore,
                             originalNodeId: originalNodeId });
  } catch (e) { return "ERRO preparando o destino: " + e; }
}

function livreRampFinalizar(tempSeqId, originalSeqId, trackStr, startStr, endStr, undoBeforeStr,
                           token, originalNodeId) {
  var original = _lvRampSeqPorId(originalSeqId), temp = _lvRampSeqPorId(tempSeqId);
  if (!original) { return "ERRO a sequencia original mudou ou foi fechada"; }
  var trackIdx = parseInt(trackStr, 10), startS = _lvNum(startStr), endS = _lvNum(endStr);
  var colou = false;
  try {
    _lvRampAbrir(original);
    var undoBefore = parseInt(undoBeforeStr, 10), undoNow = -1;
    try { app.enableQE(); undoNow = qe.project.undoStackIndex(); } catch (eU0) {}
    var colarEntrouNoUndo = undoBefore >= 0 && undoNow > undoBefore;
    var novo = null, encontrados = [], t, c;
    for (t = 0; t < original.videoTracks.numTracks; t++) {
      var tr = original.videoTracks[t];
      for (c = 0; c < tr.clips.numItems; c++) {
        var candidato = tr.clips[c];
        var temToken = String(candidato.name).indexOf(String(token)) >= 0;
        if (temToken) {
          encontrados.push({ track: t, start: candidato.start.seconds, end: candidato.end.seconds });
        }
        var posicaoExata = t === trackIdx && Math.abs(candidato.start.seconds - startS) <= 0.02 &&
                                           Math.abs(candidato.end.seconds - endS) <= 0.04;
        var nodeNovo = false;
        try { nodeNovo = !!originalNodeId && String(candidato.nodeId || "") !== String(originalNodeId); }
        catch (eNodeNovo) {}
        if (posicaoExata && (temToken || nodeNovo || colarEntrouNoUndo)) {
          novo = candidato;
        }
      }
    }
    colou = !!novo;
    if (!colou) {
      if (undoBefore >= 0 && undoNow > undoBefore) {
        try { qe.project.undo(); } catch (eU2) {}
      }
      _lvRampDesselecionar(original);
      var alvo = _lvClipeEm(original, trackIdx, startS);
      try { if (alvo) { alvo.setSelected(1, 1); } } catch (eSel) {}
      if (encontrados.length) {
        return "ERRO o Premiere colou a rampa em outra faixa ou posicao; desfiz a tentativa";
      }
      if (undoBefore >= 0 && undoNow <= undoBefore) {
        return "ERRO o atalho Colar nao chegou a Timeline; o clipe original foi mantido";
      }
      return "ERRO o Premiere executou outra operacao ao Colar; desfiz a tentativa";
    }
    try {
      var nomeLimpo = String(novo.name).replace(" " + String(token), "");
      if (nomeLimpo.slice(-7) !== " [RAMP]") { nomeLimpo += " [RAMP]"; }
      novo.name = nomeLimpo;
    } catch (eNome) {}
    _lvRampDesselecionar(original);
    try { novo.setSelected(1, 1); } catch (eNovoSel) {}
    return "OK " + _lvJson({ track: trackIdx, start: startS, end: endS, videoOnly: true,
                             pasted: true, selected: true, undoAdvanced: colarEntrouNoUndo });
  } catch (e) { return "ERRO conferindo a rampa: " + e; }
  finally {
    try { if (temp) { temp.close(); app.project.deleteSequence(temp); } } catch (eD) {}
    try { _lvRampAbrir(original); } catch (eO) {}
  }
}

function livreRampCancelarTemp(tempSeqId, originalSeqId, trackStr, startStr) {
  var temp = _lvRampSeqPorId(tempSeqId), original = _lvRampSeqPorId(originalSeqId);
  try { if (temp) { temp.close(); app.project.deleteSequence(temp); } } catch (eD) {}
  try {
    if (original) {
      _lvRampAbrir(original);
      _lvRampDesselecionar(original);
      var alvo = _lvClipeEm(original, parseInt(trackStr, 10), _lvNum(startStr));
      if (alvo) { alvo.setSelected(1, 1); }
    }
  } catch (eO) {}
  return "OK limpo";
}

function livreRampUXPSelecionar(originalSeqId, trackStr, startStr) {
  var original = _lvRampSeqPorId(originalSeqId), trackIdx = parseInt(trackStr, 10), startS = _lvNum(startStr);
  if (!original) { return "ERRO a sequencia original mudou ou foi fechada"; }
  try {
    try { original.close(); } catch (eClose) {}
    _lvRampAbrir(original);
    _lvRampDesselecionar(original);
    var alvo = _lvClipeEm(original, trackIdx, startS);
    if (!alvo) { return "ERRO o clipe selecionado mudou antes do clone UXP"; }
    alvo.setSelected(1, 1);
    return "OK " + _lvJson({ selected: true, track: trackIdx, start: startS });
  } catch (e) { return "ERRO preparando o clone UXP: " + e; }
}

function livreRampUXPFinalizar(originalSeqId, trackStr, startStr, endStr, token, nameSuffix) {
  var original = _lvRampSeqPorId(originalSeqId), trackIdx = parseInt(trackStr, 10);
  var startS = _lvNum(startStr), endS = _lvNum(endStr);
  if (!original) { return "ERRO a sequencia original mudou ou foi fechada"; }
  try {
    _lvRampAbrir(original);
    // O XMEML precisa reimportar o master para carregar o TrackItem com Time
    // Remap. Funda-o com o master original sempre que forem equivalentes; se
    // nao forem, o helper UXP ja o manteve na bin tecnica em vez de poluir a raiz.
    try { app.project.consolidateDuplicates(); } catch (eCons) {}
    var cl = _lvClipeEm(original, trackIdx, startS);
    if (!cl || Math.abs(cl.start.seconds - startS) > 0.02 || Math.abs(cl.end.seconds - endS) > 0.04) {
      return "ERRO o clone UXP nao ficou no mesmo intervalo";
    }
    var nome = String(cl.name);
    if (token && nome.indexOf(String(token)) < 0) {
      return "ERRO outro clipe ocupou o intervalo antes da finalizacao";
    }
    if (token) { nome = nome.replace(" " + String(token), ""); }
    nome = nome.replace(/ \{VIBE_RAMP_TMP_[^}]+\}$/, "");
    var suffix = String(nameSuffix || " [RAMP]");
    if (nome.slice(-suffix.length) !== suffix) { nome += suffix; }
    try { cl.name = nome; } catch (eNome) {}
    _lvRampDesselecionar(original);
    cl.setSelected(1, 1);
    _lvRampLimparSequenciasTemp(String(original.sequenceID || ""));
    return "OK " + _lvJson({ track: trackIdx, start: startS, end: endS,
                             videoOnly: true, clonedByUXP: true, duplicatesConsolidated: true });
  } catch (e) { return "ERRO finalizando o clone UXP: " + e; }
}

function livreRampUXPRestaurar(originalSeqId, trackStr, startStr) {
  var original = _lvRampSeqPorId(originalSeqId), trackIdx = parseInt(trackStr, 10);
  var startS = _lvNum(startStr);
  if (!original) { return "ERRO a sequencia original mudou ou foi fechada"; }
  try {
    _lvRampAbrir(original);
    _lvRampDesselecionar(original);
    var alvo = _lvClipeEm(original, trackIdx, startS);
    if (alvo) { alvo.setSelected(1, 1); }
    _lvRampLimparSequenciasTemp(String(original.sequenceID || ""));
    return "OK " + _lvJson({ restaurada: true, selecionado: !!alvo });
  } catch (e) { return "ERRO restaurando a sequencia original: " + e; }
}

function _lvRazor(qseq, trackIdx, tS, fps) {
  var tr = qseq.getVideoTrackAt(trackIdx);
  if (!tr) { return "track V" + (trackIdx + 1) + " não achada no QE"; }
  try { tr.razor(_lvSegParaTimecode(tS, fps)); return null; }
  catch (e) { return String(e); }
}

function _lvTemBorda(seq, trackIdx, tS, tolerancia) {
  try {
    var tr = seq.videoTracks[trackIdx];
    for (var i = 0; i < tr.clips.numItems; i++) {
      var cl = tr.clips[i];
      if (Math.abs(cl.start.seconds - tS) <= tolerancia ||
          Math.abs(cl.end.seconds - tS) <= tolerancia) { return true; }
    }
  } catch (e) {}
  return false;
}

function _lvPecaExata(seq, p, captura) {
  var track = parseInt(p && p.track, 10), ini = _lvNum(p && p.timelineIn), fim = _lvNum(p && p.timelineOut);
  var meioFrame = 1.05 / _lvNum(captura && captura.fps, 30), achou = null;
  var esperadoLogico = String(p && p.fonteId || ""), esperadoId = String(p && p.projectItemId || ""), esperadoOrig = String(p && p.orig || "");
  if (!esperadoLogico || !esperadoId || !esperadoOrig) { return null; }
  if (!(fim > ini) || !_lvTemClipeNoTempo(seq, track, ini + 0.000001, 0.000001) ||
      !_lvTemClipeNoTempo(seq, track, fim - 0.000001, 0.000001)) { return null; }
  try {
    var clips = seq.videoTracks[track].clips;
    for (var c = 0; c < clips.numItems; c++) {
      var cl = clips[c];
      if (Math.abs(cl.start.seconds - ini) <= meioFrame && Math.abs(cl.end.seconds - fim) <= meioFrame) { achou = cl; break; }
    }
  } catch (eC) {}
  if (!achou) { return null; }
  var pid = "", origem = "";
  try { pid = String(achou.projectItem.nodeId || ""); } catch (eI) {}
  if (!pid || esperadoId !== pid) { return null; }
  try { origem = String(achou.projectItem.getMediaPath() || ""); } catch (eM) {}
  if (!origem || esperadoOrig !== origem) { return null; }
  return achou;
}

function _lvClassificarPecaDireto(peca, pilha) {
  var simbolo = { ouro: "✦ ", variacao: "◆ ", duvida: "? ", lixo: "✕ " }[String(pilha)] || "";
  var marcou = false, desligou = false;
  try { if (simbolo && String(peca.name).indexOf(simbolo) !== 0) { peca.name = simbolo + String(peca.name); } marcou = !!simbolo; } catch (eN) {}
  if (String(pilha) === "lixo") { try { peca.disabled = true; desligou = true; } catch (eD) {} }
  return { aplicado:true, start:peca.start.seconds, dur:peca.end.seconds - peca.start.seconds,
    pintou:false, marcou:marcou, desligou:desligou, alterouTimeline:true, avisos:[] };
}

function _lvDecupPosTickValido(captura, plano, seq) {
  if (!captura || !plano || !seq || String(captura.sequenceGuid) !== String(seq.sequenceID || "")) { return false; }
  for (var i = 0; i < plano.length; i++) {
    if (!_lvPecaExata(seq, plano[i] || {}, captura)) { return false; }
  }
  return true;
}

function _lvDecupReceiptValido(recibo, captura, plano) {
  if (!recibo || recibo.fase !== "razor" || String(recibo.sequenceGuid) !== String(captura.sequenceGuid) ||
      Number(recibo.total || 0) !== plano.length || !(recibo.clips instanceof Array) ||
      recibo.clips.length !== (captura.clips || []).length || !(recibo.plano instanceof Array) ||
      recibo.plano.length !== plano.length) { return false; }
  var campos = ["orig", "id", "itemId", "track", "timelineInTicks", "timelineOutTicks", "mediaInTicks", "mediaOutTicks"];
  for (var i = 0; i < captura.clips.length; i++) {
    var fp = captura.clips[i] && captura.clips[i].fingerprint, got = recibo.clips[i] || {};
    if (!fp) { return false; }
    for (var f = 0; f < campos.length; f++) {
      var campo = campos[f]; if (String(fp[campo] || "") !== String(got[campo] || "")) { return false; }
    }
  }
  for (var p = 0; p < plano.length; p++) {
    var esperado = plano[p] || {}, rpl = recibo.plano[p] || {};
    if (String(esperado.track) !== String(rpl.track) || String(esperado.timelineInTicks || "") !== String(rpl.timelineInTicks || "") ||
        String(esperado.timelineOutTicks || "") !== String(rpl.timelineOutTicks || "") || String(esperado.fonteId || "") !== String(rpl.fonteId || "") ||
        String(esperado.projectItemId || "") !== String(rpl.projectItemId || "")) { return false; }
  }
  return true;
}

// QE pode retornar antes de o DOM refletir a nova borda. Reacquire a sequencia
// a cada tentativa e espera no maximo 300ms; nunca fica em polling aberto.
function _lvAguardarBorda(trackIdx, tS, tolerancia) {
  var limite = 300, passo = 50, decorrido = 0, atual = _lvSeq();
  while (decorrido <= limite) {
    atual = _lvSeq() || atual;
    if (atual && _lvTemBorda(atual, trackIdx, tS, tolerancia)) {
      return { seq: atual, ok: true };
    }
    if (decorrido >= limite) { break; }
    try { $.sleep(passo); } catch (eS) {}
    decorrido += passo;
  }
  return { seq: _lvSeq() || atual, ok: false };
}

function _lvTemClipeNoTempo(seq, trackIdx, tS, tolerancia) {
  try {
    var tr = seq.videoTracks[trackIdx];
    for (var i = 0; i < tr.clips.numItems; i++) {
      var cl = tr.clips[i];
      if (cl.start.seconds - tolerancia <= tS && cl.end.seconds + tolerancia >= tS) { return true; }
    }
  } catch (e) {}
  return false;
}

/* Aplica 1 take no local: razor em tIn e tOut + pinta/desabilita o pedaço.
   Só corta se a borda cai DENTRO de um clipe (razor em vão/borda já existente é
   inofensivo mas evita erro). Label/disable são best-effort (cosmético não derruba). */
function livreDecupSelAplicar(trackStr, tInStr, tOutStr, pilha, fpsStr, faseStr) {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var trackIdx = parseInt(trackStr, 10);
  var tIn = _lvNum(tInStr), tOut = _lvNum(tOutStr), fps = _lvNum(fpsStr, 30);
  var somenteRazor = String(faseStr || "") === "razor";
  var somenteClassificar = String(faseStr || "") === "classificar";
  if (!(fps > 0)) { fps = 30; }
  if (!(tOut > tIn)) { return "ERRO intervalo inválido"; }
  var qseq = null;
  if (!somenteClassificar) {
    try { app.enableQE(); } catch (e0) {}
    try { qseq = qe.project.getActiveSequence(); } catch (e1) {}
    if (!qseq) { return "ERRO QE indisponível pro corte (SPIKE)"; }
  }
  var meioFrame = 0.5 / fps;
  var domTrack = null;
  try { domTrack = seq.videoTracks[trackIdx]; } catch (eTrack) {}
  if (!domTrack) {
    return "OK " + _lvJson({ aplicado: false, alterouTimeline: false,
      avisos: ["faixa V" + (trackIdx + 1) + " nao encontrada"] });
  }
  try {
    if (domTrack.isLocked && domTrack.isLocked()) {
      return "OK " + _lvJson({ aplicado: false, alterouTimeline: false,
        avisos: ["faixa V" + (trackIdx + 1) + " esta bloqueada"] });
    }
  } catch (eLock) {}
  if (!somenteClassificar && (!_lvTemClipeNoTempo(seq, trackIdx, tIn + meioFrame, meioFrame) ||
      !_lvTemClipeNoTempo(seq, trackIdx, tOut - meioFrame, meioFrame))) {
    return "OK " + _lvJson({ aplicado: false, alterouTimeline: false,
      avisos: ["o intervalo nao esta inteiro sobre um clipe de video"] });
  }
  var erros = [];
  var alterouTimeline = false, tinhaIn = somenteClassificar ? true : _lvTemBorda(seq, trackIdx, tIn, meioFrame);
  var eIn = somenteClassificar ? null : (tinhaIn ? null : _lvRazor(qseq, trackIdx, tIn, fps));
  if (!eIn && !somenteRazor && !somenteClassificar) {
    var assentouIn = _lvAguardarBorda(trackIdx, tIn, meioFrame);
    if (assentouIn.seq) { seq = assentouIn.seq; }
    if (!assentouIn.ok) { eIn = "o corte de entrada não apareceu"; }
  }
  if (eIn) { erros.push("razor@in: " + eIn); }
  if (!eIn && !tinhaIn) { alterouTimeline = true; }
  var tinhaOut = somenteClassificar ? true : _lvTemBorda(seq, trackIdx, tOut, meioFrame);
  var eOut = somenteClassificar ? null : (tinhaOut ? null : _lvRazor(qseq, trackIdx, tOut, fps));
  if (!eOut && !somenteRazor && !somenteClassificar) {
    var assentouOut = _lvAguardarBorda(trackIdx, tOut, meioFrame);
    if (assentouOut.seq) { seq = assentouOut.seq; }
    if (!assentouOut.ok) { eOut = "o corte de saída não apareceu"; }
  }
  if (eOut) { erros.push("razor@out: " + eOut); }
  if (!eOut && !tinhaOut) { alterouTimeline = true; }
  if (erros.length) {
    return "OK " + _lvJson({ aplicado: false, alterouTimeline: alterouTimeline, avisos: erros });
  }
  // O DOM do Premiere só materializa os novos clips depois que esta invocação
  // JSX devolve o controle ao CEP. A primeira fase apenas planta os razors;
  // classificação/rename/disable ocorre numa segunda invocação.
  if (somenteRazor) {
    return "OK " + _lvJson({ aplicado: false, razor: true,
      alterouTimeline: alterouTimeline, avisos: [] });
  }
  // acha o pedaço recém-isolado (clipe que contém o meio do intervalo)
  var meio = (tIn + tOut) / 2, peca = null;
  try {
    var tr = seq.videoTracks[trackIdx];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      if (Math.abs(cl.start.seconds - tIn) <= meioFrame &&
          Math.abs(cl.end.seconds - tOut) <= meioFrame) { peca = cl; break; }
    }
  } catch (eP) {}
  if (!peca) {
    return "OK " + _lvJson({ aplicado: false, alterouTimeline: alterouTimeline,
      avisos: ["nao achei o pedaco isolado depois do corte"] });
  }
  // Na fase pós-razor cada invocação recebe uma peça DOM já materializada.
  // Não crie subclip nem faça overwrite aqui: essas mutações invalidam as
  // referências dos segmentos seguintes no Premiere 2026. A classificação
  // direta (nome/disable) é local à peça e não afeta os próximos segmentos.
  if (somenteClassificar) {
    var simboloDireto = { ouro: "✦ ", variacao: "◆ ", duvida: "? ", lixo: "✕ " }[String(pilha)] || "";
    var marcouDireto = false, desligouDireto = false;
    try { if (simboloDireto && String(peca.name).indexOf(simboloDireto) !== 0) { peca.name = simboloDireto + String(peca.name); } marcouDireto = !!simboloDireto; } catch (eND) {}
    if (String(pilha) === "lixo") { try { peca.disabled = true; desligouDireto = true; } catch (eDD) {} }
    return "OK " + _lvJson({ aplicado: true, start: peca.start.seconds,
      dur: peca.end.seconds - peca.start.seconds, pintou: false, marcou: marcouDireto,
      desligou: desligouDireto, alterouTimeline: true, avisos: [] });
  }
  var lab = LV_LABEL_PILHA[String(pilha)];
  var SIMB = { ouro: "✦ ", variacao: "◆ ", duvida: "? ", lixo: "✕ " };
  var pref = SIMB[String(pilha)] || "";
  var pintou = false, marcou = false;
  // COR DE VERDADE (validado live no PPro 2026): a cor do clipe na timeline vem do
  // projectItem — trackItem não tem API de label. Então: SUBCLIP por pedaço +
  // setColorLabel no subclip + overwrite EXATO do espaço (precedente do 'trocar').
  // Video-only (o razor só cortou a track de vídeo). Falhou qualquer passo -> cai
  // no fallback do símbolo no nome (sem cor, mas visível).
  if (lab !== undefined) {
    try {
      var srcIn = peca.inPoint.seconds, srcOut = peca.outPoint.seconds;
      var startPeca = peca.start.seconds;
      var master = peca.projectItem;
      var nomeSub = pref + String(peca.name).replace(/^[✦◆?✕] /, "") + " @" + startPeca.toFixed(1) + "s";
      var sub = master.createSubClip(nomeSub,
        String(Math.round(srcIn * LV_TICKS_POR_S)), String(Math.round(srcOut * LV_TICKS_POR_S)),
        0, 1, 0);
      if (sub) {
        try { sub.setColorLabel(lab); pintou = true; } catch (eC) {}
        // organiza: subclips da decupagem de seleção moram na bin "DECUPA.VIDEO ▸ SELEÇÃO"
        // (createSubClip larga no root — validado live). Best-effort.
        try {
          var binSel = null, rootI = app.project.rootItem;
          for (var b = 0; b < rootI.children.numItems; b++) {
            if (String(rootI.children[b].name) === "DECUPA.VIDEO ▸ SELEÇÃO") { binSel = rootI.children[b]; break; }
          }
          if (!binSel) { binSel = rootI.createBin("DECUPA.VIDEO ▸ SELEÇÃO"); }
          if (binSel) { sub.moveBin(binSel); }
        } catch (eB) {}
        var tr2 = seq.videoTracks[trackIdx];
        try { tr2.overwriteClip(sub, startPeca); }
        catch (eO3) { var tt = new Time(); tt.seconds = startPeca; tr2.overwriteClip(sub, tt); }
        // re-acha o pedaço (agora é a instância do subclip colorido)
        var achou = null;
        for (var c2 = 0; c2 < tr2.clips.numItems; c2++) {
          var cl2 = tr2.clips[c2];
          if (cl2.start.seconds <= meio + meioFrame && cl2.end.seconds >= meio - meioFrame) { achou = cl2; break; }
        }
        if (achou) { peca = achou; marcou = true; }
        else { pintou = false; }
      }
    } catch (eSub) { pintou = false; }
  }
  if (!pintou && !marcou) {
    // fallback: prefixa o NOME do pedaço com o símbolo (name gravável; validado live)
    try {
      if (pref && String(peca.name).indexOf(pref) !== 0) { peca.name = pref + String(peca.name); }
      marcou = !!pref;
    } catch (eN) {}
  }
  var desligou = false;
  if (String(pilha) === "lixo") {
    try { peca.disabled = true; desligou = true; } catch (eD) {}
  }
  return "OK " + _lvJson({ aplicado: true, start: peca.start.seconds,
                           dur: peca.end.seconds - peca.start.seconds,
                           pintou: pintou, marcou: marcou, desligou: desligou,
                           alterouTimeline: true, avisos: [] });
}

/* Commit CEP da decupagem: revalida o retrato e aplica o plano inteiro dentro do
   mesmo evalScript. Assim a sequência não pode trocar entre o guard e o primeiro
   corte. A aplicação por peça continua sendo a rota Premiere já validada acima. */
function livreDecupSelAplicarPlano(capturaJson, planoJson, fpsStr, faseStr, reciboJson, indiceStr) {
  var captura = _lvParse(capturaJson), plano = _lvParse(planoJson);
  if (!captura || !captura.sequenceGuid || !(plano instanceof Array) || !plano.length) {
    return "ERRO plano de decupagem inválido; a timeline não foi alterada";
  }
  var ativa = _lvSeq(), ativaGuid = "";
  try { ativaGuid = String(ativa && ativa.sequenceID || ""); } catch (eG) {}
  if (!ativaGuid || ativaGuid !== String(captura.sequenceGuid)) {
    return _lvDecupErroMudou("abra a sequência original");
  }
  var fase = String(faseStr || "classificar");
  var indice = indiceStr === undefined || indiceStr === null || indiceStr === "" ? -1 : parseInt(indiceStr, 10);
  var planoExec = plano;
  if (fase === "classificar" && reciboJson) {
    var recibo = _lvParse(reciboJson);
    if (!_lvDecupReceiptValido(recibo, captura, plano)) {
      return "OK " + _lvJson({estadoIncerto:true, alterouTimeline:true,
        avisos:["o recibo pós-razor não corresponde à seleção; confira a timeline antes de repetir"]});
    }
    if (indiceStr !== undefined && indiceStr !== null && indiceStr !== "" && !(indice >= 0 && indice < plano.length)) {
      return "OK " + _lvJson({estadoIncerto:true, alterouTimeline:true,
        avisos:["índice de peça pós-razor inválido; confira a timeline antes de repetir"]});
    }
    if (indice >= 0) { planoExec = [plano[indice]]; }
  }
  var revalidada = fase === "razor"
    ? livreDecupSelRevalidar(capturaJson)
    : (reciboJson
      ? (_lvDecupPosTickValido(captura, planoExec, ativa) ? "OK {\"ok\":true}" :
        "OK " + _lvJson({estadoIncerto:true, alterouTimeline:true,
          avisos:["o intervalo pós-razor mudou; confira a timeline antes de repetir"]}))
      : livreDecupSelRevalidar(capturaJson));
  if (!/^OK\s+/.test(String(revalidada || ""))) { return revalidada; }

  var refsBatch = null;
  if (fase === "classificar" && reciboJson) {
    refsBatch = [];
    for (var rb = 0; rb < planoExec.length; rb++) {
      var ref = _lvPecaExata(ativa, planoExec[rb] || {}, captura);
      if (!ref) { return "OK " + _lvJson({estadoIncerto:true, alterouTimeline:true,
        avisos:["a peça " + (rb + 1) + " mudou antes da classificação; confira a timeline antes de repetir"]}); }
      refsBatch.push(ref);
    }
  }

  var aplicados = 0, pulados = 0, avisos = [], alterou = false, estadoIncerto = false;
  for (var i = 0; i < planoExec.length; i++) {
    var p = planoExec[i] || {}, resposta = "", item = null;
    try {
      if (refsBatch) { resposta = "OK " + _lvJson(_lvClassificarPecaDireto(refsBatch[i], String(p.pilha || "duvida"))); }
      else { resposta = livreDecupSelAplicar(String(p.track), String(p.timelineIn),
        String(p.timelineOut), String(p.pilha || "duvida"), fpsStr, fase); }
    } catch (eAplicar) {
      estadoIncerto = true; avisos.push("o pedaço " + (i + 1) + " não respondeu: " + String(eAplicar)); break;
    }
    if (/^ERRO\s+/.test(String(resposta))) {
      pulados++; avisos.push(String(resposta).replace(/^ERRO\s+/, "")); continue;
    }
    if (!/^OK\s+/.test(String(resposta))) {
      estadoIncerto = true; avisos.push("o pedaço " + (i + 1) + " devolveu uma resposta inválida"); break;
    }
    item = _lvParse(String(resposta).replace(/^OK\s+/, ""));
    if (!item) {
      estadoIncerto = true; avisos.push("não consegui confirmar o pedaço " + (i + 1)); break;
    }
    alterou = alterou || item.alterouTimeline === true;
    if (fase === "razor") {
      if (item.razor !== true) { pulados++; avisos.push("razor não confirmado no pedaço " + (i + 1)); }
      else { aplicados++; }
    } else if (item.aplicado === true) { aplicados++; } else { pulados++; }
    if (item.avisos && typeof item.avisos.length === "number") {
      for (var a = 0; a < item.avisos.length; a++) { avisos.push(String(item.avisos[a])); }
    }
  }
  if (fase === "razor" && !estadoIncerto && !avisos.length) {
    var ids = [];
    for (var r = 0; r < (captura.clips || []).length; r++) {
      var fpr = captura.clips[r].fingerprint || {};
      ids.push({orig:String(fpr.orig || ""), id:String(fpr.id || ""), itemId:String(fpr.itemId || ""), track:fpr.track,
        timelineInTicks:String(fpr.timelineInTicks || ""), timelineOutTicks:String(fpr.timelineOutTicks || ""),
        mediaInTicks:String(fpr.mediaInTicks || ""), mediaOutTicks:String(fpr.mediaOutTicks || "")});
    }
    var planos = [];
    for (var q = 0; q < plano.length; q++) { planos.push({fonteId:String(plano[q].fonteId || ""), projectItemId:String(plano[q].projectItemId || ""), track:plano[q].track,
      timelineInTicks:String(plano[q].timelineInTicks || ""), timelineOutTicks:String(plano[q].timelineOutTicks || "")}); }
    return "OK " + _lvJson({pending:true, fase:"razor", sequenceGuid:String(captura.sequenceGuid),
      total:plano.length, clips:ids, plano:planos, alterouTimeline:alterou});
  }
  if (fase === "razor" && (estadoIncerto || avisos.length)) {
    return "OK " + _lvJson({estadoIncerto:true, alterouTimeline:alterou || aplicados > 0, avisos:avisos});
  }
  return "OK " + _lvJson({aplicados:aplicados, pulados:pulados, avisos:avisos,
    alterouTimeline:alterou, estadoIncerto:estadoIncerto});
}

/* CORREÇÃO DE COR — coleta/aplica somente os clipes de vídeo selecionados. */
function _corLerArquivo(path) {
  var f = new File(String(path || ""));
  if (!f.exists) { throw new Error("resultado_ausente"); }
  f.encoding = "UTF-8"; f.open("r"); var txt = f.read(); f.close();
  return eval("(" + txt + ")");
}
function _corMedia(cl) {
  try { return String(cl.projectItem.getMediaPath() || ""); } catch (e) { return ""; }
}
function _corLumetri(cl) {
  var cs = cl.components;
  for (var i = 0; cs && i < cs.numItems; i++) {
    if (String(cs[i].matchName || "") === "AE.ADBE Lumetri") { return cs[i]; }
  }
  return null;
}
function _corQeClip(seq, track, cl) {
  app.enableQE(); app.project.openSequence(String(seq.sequenceID));
  var qs = qe.project.getActiveSequence(), qt = qs.getVideoTrackAt(track);
  var inicio = Number(cl.start.ticks), nome = String(cl.name || "");
  for (var i = 0; i < qt.numItems; i++) {
    var it = qt.getItemAt(i), tipo = "", nm = "", st = -1;
    try { tipo = String(it.type); } catch (e0) {}
    try { nm = String(it.name || ""); } catch (e1) {}
    try { st = Number(it.start.ticks); } catch (e2) {}
    if (tipo === "Clip" && nm === nome && (st < 0 || Math.abs(st-inicio) < 2)) { return it; }
  }
  return null;
}
function _corGarantirLumetri(seq, track, cl) {
  var l = _corLumetri(cl); if (l) { return l; }
  var q = _corQeClip(seq, track, cl);
  if (!q) { throw new Error("qe_clip_nao_encontrado"); }
  var fx = qe.project.getVideoEffectByName("Cor de Lumetri") ||
    qe.project.getVideoEffectByName("Lumetri Color");
  if (!fx) { throw new Error("efeito_lumetri_nao_encontrado"); }
  q.addVideoEffect(fx); return _corLumetri(cl);
}
function _corSetProp(l, idx, val) {
  if (!l || !l.properties[idx] || typeof l.properties[idx].setValue !== "function" ||
      typeof l.properties[idx].getValue !== "function" ||
      typeof val !== "number" || !isFinite(val)) { return false; }
  var p = l.properties[idx], lido = NaN;
  /* O Lumetri recém-adicionado às vezes aceita setValue sem persistir o valor.
     Não declaramos sucesso até ler de volta o número pedido. Quatro tentativas
     internas substituem os vários cliques que o editor precisava dar na UI. */
  for (var tentativa = 0; tentativa < 4; tentativa++) {
    try {
      p.setValue(val, true);
      lido = Number(p.getValue());
      if (isFinite(lido) && Math.abs(lido - val) <= Math.max(0.001, Math.abs(val) * 0.0001)) {
        return true;
      }
    } catch (e) {}
    try { if (typeof $ !== "undefined" && $.sleep) { $.sleep(25); } } catch (eEspera) {}
  }
  return false;
}
function _corSnapshotProps(l, indices) {
  var antes = {}, i, p, valor;
  for (i = 0; i < indices.length; i++) {
    p = l && l.properties[indices[i]];
    if (!p || typeof p.getValue !== "function" || typeof p.setValue !== "function") {
      throw new Error("parametro_lumetri_indisponivel_" + indices[i]);
    }
    try { valor = p.getValue(); } catch (eLer) {
      throw new Error("parametro_lumetri_ilegivel_" + indices[i]);
    }
    if (typeof valor !== "number" || !isFinite(valor)) {
      throw new Error("parametro_lumetri_nao_numerico_" + indices[i]);
    }
    antes[indices[i]] = valor;
  }
  return antes;
}
function _corReverterProps(l, antes, indices) {
  var falhas = 0;
  for (var i = 0; i < indices.length; i++) {
    if (!_corSetProp(l, indices[i], antes[indices[i]])) { falhas++; }
  }
  return falhas;
}

/* Diretor IA: prepara a mesma entrada da ferramenta Livre selecionando somente
   cortes de video com midia real. Camadas de ajuste, geradores e audio ficam de fora. */
function livreCorSelecionarTodosVideos() {
  var seq = _lvSeq();
  if (!seq) { return "ERRO sem sequencia ativa"; }
  var selecionados = 0, ignorados = 0;
  try {
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var tr = seq.videoTracks[t];
      for (var c = 0; c < tr.clips.numItems; c++) {
        var cl = tr.clips[c], media = "";
        try { media = String(cl.projectItem.getMediaPath() || ""); } catch (eM) {}
        if (media) {
          try { cl.setSelected(1, 1); } catch (eS) {}
          selecionados++;
        } else {
          try { cl.setSelected(0, 1); } catch (eD) {}
          ignorados++;
        }
      }
    }
    for (var a = 0; a < seq.audioTracks.numTracks; a++) {
      for (var ac = 0; ac < seq.audioTracks[a].clips.numItems; ac++) {
        try { seq.audioTracks[a].clips[ac].setSelected(0, 0); } catch (eA) {}
      }
    }
  } catch (e) { return "ERRO selecionando os cortes para cor: " + e; }
  return "OK " + _lvJson({ selecionados: selecionados, ignorados: ignorados });
}

function livreCorColetarSelecionados() {
  var seq = app.project && app.project.activeSequence;
  if (!seq) { return "ERRO abra uma sequência no Premiere primeiro"; }
  var clips = [];
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c], selecionado = false;
      try { selecionado = !!cl.isSelected(); } catch (eS) {}
      var media = _corMedia(cl);
      if (!selecionado || !media) { continue; }
      clips.push({id:"v"+t+"c"+c, media:media, track:t, clipIndex:c,
        startTicks:String(cl.start.ticks), inTicks:String(cl.inPoint.ticks),
        outTicks:String(cl.outPoint.ticks), inSeconds:Number(cl.inPoint.seconds || 0),
        outSeconds:Number(cl.outPoint.seconds || 0), nome:String(cl.name || "")});
    }
  }
  if (!clips.length) { return "ERRO selecione pelo menos um take de vídeo na timeline"; }
  return "OK " + _lvJson({schema:1, sequenciaID:String(seq.sequenceID || ""), clips:clips});
}

function livreCorAplicarSelecionados(resultadoPath) {
  var seq = app.project && app.project.activeSequence;
  if (!seq) { return "ERRO abra uma sequência no Premiere primeiro"; }
  var dados;
  try { dados = _corLerArquivo(resultadoPath); } catch (eL) { return "ERRO " + eL; }
  if (String(dados.sequenciaID || "") !== String(seq.sequenceID || "")) {
    return "ERRO selecao_mudou_durante_analise: sequência ativa mudou";
  }
  var itens = dados.clips || [], alvos = [], i;
  /* Pré-valida tudo antes do primeiro setValue: ou o gesto ainda é o mesmo, ou nada muda. */
  for (i = 0; i < itens.length; i++) {
    var r = itens[i], m = /^v(\d+)c(\d+)$/.exec(String(r.id || ""));
    if (!m) { return "ERRO resultado inválido"; }
    var t = Number(m[1]), c = Number(m[2]), cl = null, sel = false;
    try { cl = seq.videoTracks[t].clips[c]; } catch (eC) {}
    try { sel = !!(cl && cl.isSelected()); } catch (eS) {}
    if (!cl || !sel || _corMedia(cl) !== String(r.media || "") ||
        String(cl.start.ticks) !== String(r.startTicks) ||
        String(cl.inPoint.ticks) !== String(r.inTicks) ||
        String(cl.outPoint.ticks) !== String(r.outTicks)) {
      return "ERRO selecao_mudou_durante_analise: selecione novamente e tente de novo";
    }
    alvos.push({track:t, clip:cl, resultado:r});
  }
  var ok = 0, erros = [], reversoesFalhas = 0;
  for (i = 0; i < alvos.length; i++) {
    var a = alvos[i], v = a.resultado.valores || {}, l = null, antes = null;
    var criouLumetri = false;
    var indices = [14,15,16,19,20,21,22,23,24];
    try {
      criouLumetri = !_corLumetri(a.clip);
      l = _corGarantirLumetri(seq, a.track, a.clip);
      if (!l) { throw new Error("lumetri_nao_apareceu"); }
      antes = _corSnapshotProps(l, indices);
      if (!_corSetProp(l,14,Number(v.temperatura))) { throw new Error("falha_temperatura"); }
      if (!_corSetProp(l,15,Number(v.tonalidade))) { throw new Error("falha_tonalidade"); }
      if (!_corSetProp(l,16,Number(v.saturacao))) { throw new Error("falha_saturacao"); }
      if (!_corSetProp(l,19,Number(v.exposicao))) { throw new Error("falha_exposicao"); }
      if (!_corSetProp(l,20,Number(v.contraste))) { throw new Error("falha_contraste"); }
      if (!_corSetProp(l,21,Number(v.realces))) { throw new Error("falha_realces"); }
      if (!_corSetProp(l,22,Number(v.sombras))) { throw new Error("falha_sombras"); }
      if (!_corSetProp(l,23,Number(v.brancos))) { throw new Error("falha_brancos"); }
      if (!_corSetProp(l,24,Number(v.pretos))) { throw new Error("falha_pretos"); }
      ok++;
    } catch (eA) {
      var falhouReversao = antes && l ? _corReverterProps(l, antes, indices) : 0;
      if (criouLumetri) { falhouReversao++; }
      reversoesFalhas += falhouReversao;
      erros.push(a.resultado.id + ":" + eA + (falhouReversao ? ":rollback_incompleto" : ""));
    }
  }
  return "OK " + _lvJson({aplicados:ok, erros:erros, parcial:erros.length > 0,
    reversoesFalhas:reversoesFalhas, alterouTimeline:ok > 0 || reversoesFalhas > 0,
    falhasAnalise:(dados.falhas || []).length, calibragem:String(dados.calibragem || "")});
}

function _lvSegParaTimecode(s, fps) {
  // timecode HH:MM:SS:FF com o fps REAL (o editar.jsx assume 30; aqui é paramétrico)
  if (s < 0) { s = 0; }
  try {
    var seq = app.project.activeSequence;
    var settings = seq.getSettings();
    var tempo = new Time(); tempo.seconds = s;
    var display = seq.videoDisplayFormat;
    if (display === undefined || display === null) { display = settings.videoDisplayFormat; }
    return tempo.getFormatted(settings.videoFrameRate, display);
  } catch (eFormatted) {}
  var f = Math.round(fps);
  var tot = Math.round(s * f);
  var ff = tot % f; tot = (tot - ff) / f;
  var ss = tot % 60; tot = (tot - ss) / 60;
  var mm = tot % 60; var hh = (tot - mm) / 60;
  function z(x) { return (x < 10 ? "0" : "") + x; }
  return z(hh) + ":" + z(mm) + ":" + z(ss) + ":" + z(ff);
}
