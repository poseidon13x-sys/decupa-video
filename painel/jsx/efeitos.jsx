/* efeitos.jsx - efeitos nativos parametrizados para a aba LIVRE e o Diretor.
 *
 * Entrada:
 *   fxAplicar(jobJson)
 *   fxExposicaoDupla(jobJson)
 *   {
 *     familia: "flash|glow|bounce|glitch|flicker",
 *     preset: "...", fps: 24, dur_frames: 8, intensidade: 0..100,
 *     ancora: "entrada|meio|saida|playhead", playhead: 12.3,
 *     alvos: [{track:0, start:10, end:14, nodeId:"...", params:{at:12}}],
 *     params: {...}
 *   }
 *
 * `targets` e `variante` sao aliases para o Diretor. Track e tempos sao da
 * timeline; os keyframes sao convertidos para o tempo de midia do clipe.
 * O QE so adiciona o efeito. Toda configuracao e feita no DOM oficial.
 */

var FX_TICKS_POR_S = 254016000000;

function _fxParse(s) {
  try { return eval("(" + s + ")"); } catch (e) { return null; }
}

function _fxNum(v, fallback) {
  var n = Number(v);
  return isNaN(n) ? fallback : n;
}

function _fxClamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function _fxEsc(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
    .replace(/\r/g, " ").replace(/\n/g, " ").replace(/\t/g, " ");
}

function _fxJson(v) {
  if (v === null || v === undefined) { return "null"; }
  var t = typeof v;
  if (t === "number") { return isFinite(v) ? String(v) : "0"; }
  if (t === "boolean") { return v ? "true" : "false"; }
  if (t === "string") { return '"' + _fxEsc(v) + '"'; }
  if (v instanceof Array) {
    var a = [];
    for (var i = 0; i < v.length; i++) { a.push(_fxJson(v[i])); }
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in v) {
    if (v.hasOwnProperty(k)) { p.push('"' + _fxEsc(k) + '":' + _fxJson(v[k])); }
  }
  return "{" + p.join(",") + "}";
}

function _fxUndoIndice() {
  try { app.enableQE(); return Number(qe.project.undoStackIndex()); } catch (e) { return -1; }
}

function _fxDesfazerAteIndice(indice, limite) {
  if (!(indice >= 0)) { return false; }
  for (var i = 0; i < Math.max(1, limite); i++) {
    var atual = _fxUndoIndice();
    if (atual === indice) { return true; }
    if (!(atual > indice)) { return false; }
    try { qe.project.undo(); } catch (eU) { return false; }
    try { $.sleep(10); } catch (eS) {}
  }
  return _fxUndoIndice() === indice;
}

function _fxNorm(s) {
  return String(s || "").toLowerCase()
    .replace(/[\u00e0\u00e1\u00e2\u00e3\u00e4]/g, "a")
    .replace(/[\u00e8\u00e9\u00ea\u00eb]/g, "e")
    .replace(/[\u00ec\u00ed\u00ee\u00ef]/g, "i")
    .replace(/[\u00f2\u00f3\u00f4\u00f5\u00f6]/g, "o")
    .replace(/[\u00f9\u00fa\u00fb\u00fc]/g, "u")
    .replace(/\u00e7/g, "c").replace(/[^a-z0-9]+/g, " ")
    .replace(/^\s+|\s+$/g, "");
}

function _fxTrackIndex(v) {
  var s = String(v === undefined ? "" : v);
  var n;
  if (/^[vV]\d+$/.test(s)) { n = parseInt(s.substring(1), 10) - 1; }
  else { n = parseInt(s, 10); }
  return isNaN(n) ? -1 : n;
}

function _fxMerge(a, b) {
  var out = {}, k;
  if (a) { for (k in a) { if (a.hasOwnProperty(k)) { out[k] = a[k]; } } }
  if (b) { for (k in b) { if (b.hasOwnProperty(k)) { out[k] = b[k]; } } }
  return out;
}

function _fxNodeId(cl) {
  try { return String(cl.nodeId || ""); } catch (e) { return ""; }
}

function _fxProjectNodeId(cl) {
  try { return String(cl.projectItem.nodeId || ""); } catch (e) { return ""; }
}

function _fxTargetClipIndex(alvo) {
  var raw = alvo.clipIndex;
  if (raw === undefined) { raw = alvo.clip_index; }
  if (raw === undefined) { raw = alvo.timelineIndex; }
  if (raw === undefined) { raw = alvo.timeline_index; }
  if (raw === undefined) { raw = alvo.occurrence; }
  if (raw === undefined) { raw = alvo.ocorrencia; }
  if (raw === undefined || raw === null || String(raw) === "") { return -1; }
  var n = Number(raw);
  return (!isNaN(n) && n >= 0 && Math.floor(n) === n) ? n : -1;
}

function _fxSameNode(cl, nodeId) {
  return !!nodeId && (_fxNodeId(cl) === nodeId || _fxProjectNodeId(cl) === nodeId);
}

function _fxDomClip(seq, alvo, fps) {
  var ti = _fxTrackIndex(alvo.track);
  if (ti < 0 || ti >= seq.videoTracks.numTracks) { return null; }
  var tr = seq.videoTracks[ti], nodeId = String(alvo.nodeId || "");
  var start = _fxNum(alvo.start, _fxNum(alvo.t0, NaN));
  var clipIndex = _fxTargetClipIndex(alvo);
  var tolerancia = Math.max(0.002, 0.55 / Math.max(1, fps));
  var temStart = !isNaN(start);

  // O indice e uma identidade de ocorrencia na faixa. Quando vier junto do
  // tempo, ambos precisam continuar coerentes para nao acertar um indice velho.
  if (clipIndex >= 0 && clipIndex < tr.clips.numItems) {
    var direto = tr.clips[clipIndex];
    if (direto) {
      var diretoOk = !temStart || Math.abs(_fxNum(direto.start.seconds, -1e20) - start) <= tolerancia;
      if (diretoOk && (!nodeId || _fxSameNode(direto, nodeId))) {
        return { clip: direto, track: ti, index: clipIndex };
      }
    }
  }

  // nodeId identifica o item de projeto, nao a ocorrencia na timeline. Sem
  // tempo ou indice explicito, duas copias do mesmo take sao indistinguiveis.
  if (!temStart) { return null; }

  var melhor = null, dmin = 1e20, melhorMesmoNode = false;
  for (var i = 0; i < tr.clips.numItems; i++) {
    var cl = tr.clips[i];
    if (!cl) { continue; }
    var mesmoNode = _fxSameNode(cl, nodeId);
    if (nodeId && !mesmoNode) { continue; }
    var d = Math.abs(_fxNum(cl.start.seconds, -1e20) - start);
    if (d <= tolerancia) {
      if (d < dmin - 0.000001 ||
          (Math.abs(d - dmin) <= 0.000001 && mesmoNode && !melhorMesmoNode)) {
        melhor = { clip: cl, track: ti, index: i };
        dmin = d;
        melhorMesmoNode = mesmoNode;
      }
    }
  }
  return melhor;
}

function _fxQeSeconds(v) {
  if (v === null || v === undefined) { return NaN; }
  try { if (v.seconds !== undefined) { return Number(v.seconds); } } catch (e0) {}
  try { if (v.secs !== undefined) { return Number(v.secs); } } catch (e1) {}
  try { if (v.ticks !== undefined) { return Number(v.ticks) / FX_TICKS_POR_S; } } catch (e2) {}
  var n = Number(v);
  return isNaN(n) ? NaN : n;
}

function _fxQeClip(qseq, domRef, fps) {
  var qtr = null;
  try { qtr = qseq.getVideoTrackAt(domRef.track); } catch (e0) {}
  if (!qtr) { return null; }
  var wanted = _fxNum(domRef.clip.start.seconds, NaN);
  var tolerancia = Math.max(0.003, 0.6 / Math.max(1, fps));
  var n = 0;
  try { n = Number(qtr.numItems); } catch (e1) {}
  if (!(n >= 0)) { n = 0; }
  var fallback = null;
  for (var i = 0; i < n; i++) {
    var qi = null;
    try { qi = qtr.getItemAt(i); } catch (e2) {}
    if (!qi) { continue; }
    if (i === domRef.index) { fallback = qi; }
    var qs = NaN;
    try { qs = _fxQeSeconds(qi.start); } catch (e3) {}
    if (!isNaN(qs) && !isNaN(wanted) && Math.abs(qs - wanted) <= tolerancia) { return qi; }
  }
  if (fallback) { return fallback; }
  try { return qtr.getItemAt(domRef.index); } catch (e4) {}
  return null;
}

function _fxCompName(comp) {
  var a = "", b = "";
  try { a = String(comp.matchName || ""); } catch (e0) {}
  try { b = String(comp.displayName || ""); } catch (e1) {}
  return { matchName: a, displayName: b };
}

function _fxCompSignature(comp) {
  var cn = _fxCompName(comp);
  return cn.matchName + "\u001f" + _fxNorm(cn.displayName);
}

function _fxComponentSnapshot(cl) {
  var out = [], comps = null;
  try { comps = cl.components; } catch (e0) {}
  if (!comps) { return out; }
  for (var i = 0; i < comps.numItems; i++) {
    try {
      var cn = _fxCompName(comps[i]);
      out.push({ ref: comps[i], signature: _fxCompSignature(comps[i]),
        matchName: cn.matchName, displayName: cn.displayName });
    } catch (e1) {}
  }
  return out;
}

/* Acha componentes PRE-EXISTENTES (do snapshot "antes") que sumiram no
   snapshot "depois", por CONTAGEM de assinatura (matchName+displayName
   normalizado) -- so acusa sumico se a contagem daquela assinatura CAIU,
   nunca por causa de reordenacao. Achado ao vivo (R8-06): Flash apaga
   Glitch/Geometry(Bounce)/Glow pre-existentes (efeitos Mettle SkyBox
   parecem exclusivos por clipe no proprio Premiere) sem avisar -- o codigo
   nunca chama remove(), entao a unica forma de nao mentir pro editor e
   DETECTAR e AVISAR. */
function _fxComponentesSumidos(antes, depois) {
  var contD = {}, vistos = {}, sumiram = [], i;
  for (i = 0; i < depois.length; i++) {
    contD[depois[i].signature] = (contD[depois[i].signature] || 0) + 1;
  }
  for (i = 0; i < antes.length; i++) {
    var item = antes[i], s = item.signature;
    vistos[s] = (vistos[s] || 0) + 1;
    if (vistos[s] > (contD[s] || 0)) {
      sumiram.push(item.displayName || item.matchName || s);
    }
  }
  return sumiram;
}

/* BUG (fila de correcoes bateria R5-R8, item 5, 17/08): Flicker promete
   "Ctrl+Z desfaz" (sufixo generico de livre.js pros 5 efeitos-assinatura)
   mas o preset padrao ("skip") so escreve keyframes num componente que JA
   EXISTIA (Opacity, fixo -- _fxFindComponent, nunca addVideoEffect). Os
   outros 4 efeitos sempre ADICIONAM um componente novo via QE
   (_fxEnsureComponent) -- confirmado ao vivo que e essa adicao que o
   Premiere registra na pilha de Undo; so escrever keyframe num componente
   preexistente NAO fica undoavel (mesma familia de lacuna de seq.markers e
   TrackItem.move(), ja conhecidas neste codigo). A promessa de Ctrl+Z so e
   honesta quando TODO alvo aplicado com sucesso adicionou algo de verdade. */
function _fxOutUndoavel(resultados) {
  for (var i = 0; i < resultados.length; i++) {
    var r = resultados[i];
    if (r && r.ok && !(r.adicionados && r.adicionados.length)) { return false; }
  }
  return true;
}

/* Achado ao vivo (passo 0 da fila de correcoes, reprova do Flash pos-sync
   do CEP, 17/08): clipe com Glitch+Glow, Flash falhou por completo (out.ok
   false) E o Premiere tirou Glitch/Glow do clipe do mesmo jeito (R8-06,
   _fxComponentesSumidos acima). Quando a familia INTEIRA falha, o lado JS
   (_fxResposta) so mostra out.motivo -- se esse motivo for so o porque
   TECNICO do proprio efeito nao ter confirmado, o aviso de componente
   sumido fica enterrado em avisos[1+] e nunca chega no editor. Prioriza o
   aviso de sumico (perda real de trabalho de outra ferramenta) igual mas
   ANEXADO ao motivo tecnico original -- nenhum dos dois se perde. */
function _fxMotivoComSumico(motivoPrincipal, resultados) {
  for (var i = 0; i < resultados.length; i++) {
    var r = resultados[i];
    if (r && r.componentesRemovidos && r.componentesRemovidos.length) {
      return motivoPrincipal + " · o Premiere tirou " + r.componentesRemovidos.join(", ") + " do clipe";
    }
  }
  return motivoPrincipal;
}

function _fxQeComponentSnapshot(qeClip) {
  var out = [], n = 0;
  if (!qeClip) { return out; }
  try { n = Number(qeClip.numComponents); } catch (e0) {}
  if (!(n >= 0)) { n = 0; }
  for (var i = 0; i < n; i++) {
    try {
      var comp = qeClip.getComponentAt(i), id = "", matchName = "", name = "";
      try { id = String(comp.id); } catch (e1) {}
      try { matchName = String(comp.matchName || ""); } catch (e2) {}
      try { name = String(comp.name || ""); } catch (e3) {}
      out.push({ id: id, matchName: matchName, name: name, index: i });
    } catch (e4) {}
  }
  return out;
}

function _fxComponentMatches(comp, spec) {
  var cn = _fxCompName(comp), i;
  for (i = 0; i < spec.matches.length; i++) {
    if (cn.matchName === spec.matches[i]) { return true; }
  }
  var dn = _fxNorm(cn.displayName);
  for (i = 0; i < spec.names.length; i++) {
    if (dn === _fxNorm(spec.names[i])) { return true; }
  }
  return false;
}

/* O Premiere pode inserir o efeito no meio da pilha, e nao necessariamente no
   final. Primeiro usa identidade dos wrappers DOM para separar exatamente a
   instancia nova. Se o host recriar os wrappers, cai no diff por quantidade de
   cada (matchName, displayName); uma duplicata ambigua e recusada para nunca
   configurar por engano um efeito manual preexistente. */
function _fxFindAddedComponent(before, cl, spec, beforeQe, qeClip) {
  /* O QE expoe um id por instancia. Quando existe, ele resolve ate duas
     instancias identicas; a ordem QE e DOM foi validada no PP 26.2. */
  if (beforeQe && qeClip) {
    var afterQe = _fxQeComponentSnapshot(qeClip), ids = {}, qi, qj;
    for (qi = 0; qi < beforeQe.length; qi++) {
      if (beforeQe[qi].id) { ids[beforeQe[qi].id] = true; }
    }
    for (qi = 0; qi < afterQe.length; qi++) {
      var qnovo = afterQe[qi];
      if (!qnovo.id || ids[qnovo.id]) { continue; }
      var qmatch = false;
      for (qj = 0; qj < spec.matches.length; qj++) {
        if (qnovo.matchName === spec.matches[qj]) { qmatch = true; break; }
      }
      if (!qmatch) {
        for (qj = 0; qj < spec.names.length; qj++) {
          if (_fxNorm(qnovo.name) === _fxNorm(spec.names[qj])) { qmatch = true; break; }
        }
      }
      if (qmatch) {
        try {
          var domNoIndice = cl.components[qnovo.index];
          if (_fxComponentMatches(domNoIndice, spec)) { return domNoIndice; }
        } catch (eQe) {}
      }
    }
  }

  var after = _fxComponentSnapshot(cl), used = [], novosPorRef = [];
  var i, j, found, matched = 0;
  for (i = 0; i < after.length; i++) {
    found = -1;
    for (j = 0; j < before.length; j++) {
      if (!used[j] && after[i].ref === before[j].ref) { found = j; break; }
    }
    if (found >= 0) { used[found] = true; matched++; }
    else { novosPorRef.push(after[i].ref); }
  }
  if (matched === before.length) {
    for (i = 0; i < novosPorRef.length; i++) {
      if (_fxComponentMatches(novosPorRef[i], spec)) { return novosPorRef[i]; }
    }
    if (novosPorRef.length === 1) { return novosPorRef[0]; }
  }

  var beforeCount = {}, seen = {}, deltas = [], sig;
  for (i = 0; i < before.length; i++) {
    sig = before[i].signature;
    beforeCount[sig] = (beforeCount[sig] || 0) + 1;
  }
  for (i = 0; i < after.length; i++) {
    sig = after[i].signature;
    seen[sig] = (seen[sig] || 0) + 1;
    if (seen[sig] > (beforeCount[sig] || 0)) {
      deltas.push({ ref: after[i].ref, signature: sig,
        duplicado: (beforeCount[sig] || 0) > 0 });
    }
  }
  for (i = 0; i < deltas.length; i++) {
    if (!deltas[i].duplicado && _fxComponentMatches(deltas[i].ref, spec)) {
      return deltas[i].ref;
    }
  }
  if (deltas.length === 1 && !deltas[0].duplicado) { return deltas[0].ref; }
  return null;
}

function _fxFindComponent(cl, spec) {
  var comps = null;
  try { comps = cl.components; } catch (e0) {}
  if (!comps) { return null; }
  for (var i = 0; i < comps.numItems; i++) {
    var comp = comps[i], cn = _fxCompName(comp), j;
    for (j = 0; j < spec.matches.length; j++) {
      if (cn.matchName === spec.matches[j]) { return comp; }
    }
    var dn = _fxNorm(cn.displayName);
    for (j = 0; j < spec.names.length; j++) {
      if (dn === _fxNorm(spec.names[j])) { return comp; }
    }
  }
  return null;
}

function _fxEffectListLength(list) {
  try { if (list.length !== undefined) { return Number(list.length); } } catch (e0) {}
  try { if (list.numItems !== undefined) { return Number(list.numItems); } } catch (e1) {}
  return 0;
}

function _fxEffectListAt(list, i) {
  try { if (list[i] !== undefined) { return list[i]; } } catch (e0) {}
  try { if (list.getItemAt) { return list.getItemAt(i); } } catch (e1) {}
  return null;
}

function _fxEffectName(item) {
  if (item === null || item === undefined) { return ""; }
  try { if (item.name) { return String(item.name); } } catch (e0) {}
  try { if (item.displayName) { return String(item.displayName); } } catch (e1) {}
  try { return String(item); } catch (e2) { return ""; }
}

function _fxValidVideoEffect(item) {
  if (!item) { return false; }
  var name = "";
  try { name = String(item.name || ""); } catch (e0) {}
  if (!name) { try { name = String(item.displayName || ""); } catch (e1) {} }
  return !!_fxNorm(name);
}

function _fxGetVideoEffect(spec) {
  var i, fx = null;
  for (i = 0; i < spec.names.length; i++) {
    try {
      fx = qe.project.getVideoEffectByName(spec.names[i]);
      /* Nome inexistente devolve um wrapper QE truthy com `name` vazio no
         PP 26.2. Nao aceitar esse falso positivo: deixa os aliases/fallback
         continuarem ate um descritor de efeito real. */
      if (_fxValidVideoEffect(fx)) { return fx; }
    } catch (e0) { fx = null; }
  }
  var list = null;
  try { list = qe.project.getVideoEffectList(); } catch (e1) {}
  if (!list) { return null; }
  var aliases = [], j;
  for (j = 0; j < spec.names.length; j++) { aliases.push(_fxNorm(spec.names[j])); }
  for (i = 0; i < _fxEffectListLength(list); i++) {
    var exact = _fxEffectName(_fxEffectListAt(list, i));
    var norm = _fxNorm(exact);
    for (j = 0; j < aliases.length; j++) {
      if (norm === aliases[j]) {
        try {
          fx = qe.project.getVideoEffectByName(exact);
          if (_fxValidVideoEffect(fx)) { return fx; }
        } catch (e2) {}
      }
    }
  }
  return null;
}

function _fxEnsureComponent(domClip, qeClip, spec, estado) {
  if (!qeClip) { estado.avisos.push("QE nao encontrou o clipe para adicionar " + spec.id); return null; }
  var before = _fxComponentSnapshot(domClip);
  var beforeQe = _fxQeComponentSnapshot(qeClip);
  var fx = _fxGetVideoEffect(spec);
  if (!fx) { estado.avisos.push("efeito " + spec.id + " nao encontrado no Premiere"); return null; }
  try { qeClip.addVideoEffect(fx); } catch (e1) {
    estado.avisos.push("falha ao adicionar " + spec.id + ": " + (e1.message || e1));
    return null;
  }
  try { $.sleep(20); } catch (e2) {}
  var comp = null;
  try { comp = _fxFindAddedComponent(before, domClip, spec, beforeQe, qeClip); } catch (e3) { comp = null; }
  if (!comp) {
    estado.residuo = true;
    estado.avisos.push(spec.id + " foi adicionado, mas o DOM nao o recuperou");
    return null;
  }
  estado.adicionados.push(spec.id);
  return comp;
}

/* ---------------------------------------------------------------------------
   DESFAZER A PROPRIA TENTATIVA.

   Ate 17/08 o codigo dizia (fxAplicar) que "o CEP nao consegue remove-los com
   seguranca" e por isso o Flash que nao confirmava deixava 4 efeitos orfaos no
   clipe (Cor de Lumetri + Niveis + Desvios cromaticos para VR + Desfoque
   direcional), todos com keyframes reais, enquanto a recusa dizia "Nao deu".
   Medido ao vivo no PP 26.2 (probes _03_probe_remove.py / _04_probe_qeid.py):
     - o DOM NAO expoe Component.remove ("comp.remove is not a function");
     - o QE expoe .remove() por componente e ele funciona;
     - o QE da um id por INSTANCIA, entao da para tirar exatamente a instancia
       que este codigo adicionou mesmo que o clipe ja tivesse outra igual
       (provado com dois "Cor de Lumetri" no mesmo clipe: saiu so o novo);
     - o Premiere pode inserir o novo NO MEIO da pilha, nao no fim -- por isso
       a identificacao e por id, nunca por posicao;
     - logo depois do remove a lista do QE ainda vem desatualizada, entao a
       confirmacao e feita pelo DOM (contagem de componentes tem de cair).
   Sem id confiavel nao se remove nada: melhor um orfao AVISADO do que apagar
   um efeito que o editor colocou na mao.
   --------------------------------------------------------------------------- */
function _fxQeIdAdicionado(antesQe, qeClip) {
  var vistos = {}, i, depois = _fxQeComponentSnapshot(qeClip);
  for (i = 0; i < antesQe.length; i++) {
    if (antesQe[i].id) { vistos[antesQe[i].id] = true; }
  }
  for (i = 0; i < depois.length; i++) {
    if (depois[i].id && !vistos[depois[i].id]) { return depois[i].id; }
  }
  return "";
}

function _fxRemoverComponenteQe(qeClip, domClip, qeId) {
  if (!qeClip || !qeId) { return false; }
  var antes = _fxComponentSnapshot(domClip).length;
  var snap = _fxQeComponentSnapshot(qeClip), alvo = -1, i;
  for (i = 0; i < snap.length; i++) {
    if (snap[i].id === qeId) { alvo = snap[i].index; }
  }
  if (alvo < 0) { return false; }
  try { qeClip.getComponentAt(alvo).remove(); } catch (e0) { return false; }
  try { $.sleep(20); } catch (e1) {}
  return _fxComponentSnapshot(domClip).length < antes;
}

/* Adiciona ja sabendo como desfazer: guarda o id QE da instancia nova. */
function _fxAdicionarRemovivel(ctx, spec) {
  var antesQe = _fxQeComponentSnapshot(ctx.qcl);
  var comp = _fxEnsureComponent(ctx.cl, ctx.qcl, spec, ctx.estado);
  if (!comp) { return null; }
  return { comp: comp, spec: spec, qeId: _fxQeIdAdicionado(antesQe, ctx.qcl) };
}

function _fxTirarDaLista(lista, valor) {
  if (!lista) { return false; }
  for (var i = lista.length - 1; i >= 0; i--) {
    if (lista[i] === valor) { lista.splice(i, 1); return true; }
  }
  return false;
}

function _fxRemoverAdicionado(ctx, add) {
  if (!add) { return true; }
  if (_fxRemoverComponenteQe(ctx.qcl, ctx.cl, add.qeId)) {
    _fxTirarDaLista(ctx.estado.adicionados, add.spec.id);
    return true;
  }
  return false;
}

/* Duas varreduras, nao uma. Antes o nome exato e o "contem" disputavam na MESMA passada,
   entao o primeiro parametro da lista que apenas CONTIVESSE o nome ganhava do parametro que
   se chamava exatamente aquilo. No VR Digital Glitch isso e uma bomba armada: procurar
   "Ruido" pode cair em "Ruido de Cor", e procurar "Distorcao" pode cair em "Distorcao de cor"
   — nao morde hoje so porque os grupos vem ANTES dos filhos neste host. Nome exato primeiro. */
function _fxParam(comp, index, names) {
  var props = null;
  try { props = comp.properties; } catch (e0) {}
  if (!props) { return null; }
  var achado = _fxParamPorNome(props, names, true);
  if (achado) { return achado; }
  achado = _fxParamPorNome(props, names, false);
  if (achado) { return achado; }
  try { if (index >= 0 && index < props.numItems) { return props[index]; } } catch (e2) {}
  return null;
}

function _fxParamPorNome(props, names, exato) {
  var i, j;
  for (i = 0; i < props.numItems; i++) {
    var dn = "";
    try { dn = _fxNorm(props[i].displayName || ""); } catch (e1) {}
    if (!dn) { continue; }
    for (j = 0; j < names.length; j++) {
      var wanted = _fxNorm(names[j]);
      if (exato) {
        if (dn === wanted) { return props[i]; }
      } else if (wanted.length > 3 && dn.indexOf(wanted) >= 0) {
        return props[i];
      }
    }
  }
  return null;
}

function _fxSetStatic(param, value) {
  if (!param) { return false; }
  try { param.setValue(value, true); return true; } catch (e0) {}
  try { param.setValue(value, 1); return true; } catch (e1) {}
  return false;
}

function _fxMediaSec(cl, timelineSec) {
  var st = _fxNum(cl.start.seconds, 0), inp = 0;
  try { inp = _fxNum(cl.inPoint.seconds, 0); } catch (e0) {}
  return Math.max(0, inp + (timelineSec - st));
}

function _fxTime(sec) {
  var t = new Time();
  t.seconds = sec;
  return t;
}

function _fxSetKey(param, sec, value) {
  var tm = _fxTime(sec), added = false;
  try { param.addKey(tm); added = true; } catch (e0) {}
  if (!added) { try { param.addKey(sec); added = true; } catch (e1) {} }
  try { param.setValueAtKey(tm, value, true); return true; } catch (e2) {}
  try { param.setValueAtKey(sec, value, true); return true; } catch (e3) {}
  return false;
}

/* Dois pontos pedidos que caem no MESMO tempo de midia viram UM keyframe so,
   com o ultimo valor. Isso nao e detalhe: com a ancora "entrada" (o padrao da
   Livre) o pico do Flash cai exatamente no inicio da janela, entao o triplet
   [inicio 0, pico, fim 0] vira [inicio pico, fim 0] -- que e o desenho certo
   de um flash no corte. Escrita e conferencia precisam olhar a MESMA lista.
   Conferir a lista crua fazia o Flash padrao reprovar sempre (reprova viva
   17/08: Exposicao ficou com 2 keyframes, 18.184833=2 e 18.435083=0, e a
   resposta ainda dizia "o Premiere nao manteve os valores do Flash"). */
function _fxKeysUnicos(cl, keys) {
  var unicos = [], i, j;
  if (!keys) { return unicos; }
  for (i = 0; i < keys.length; i++) {
    var sec = _fxMediaSec(cl, keys[i].t), achou = false;
    for (j = 0; j < unicos.length; j++) {
      if (Math.abs(unicos[j].t - sec) < 0.00001) {
        unicos[j].v = keys[i].v;
        achou = true;
        break;
      }
    }
    if (!achou) { unicos.push({ t: sec, v: keys[i].v }); }
  }
  return unicos;
}

function _fxApplyKeys(param, cl, keys) {
  if (!param || !keys || !keys.length) { return 0; }
  try { param.setTimeVarying(true); } catch (e0) { return 0; }
  var unicos = _fxKeysUnicos(cl, keys), ok = 0, i;
  for (i = 0; i < unicos.length; i++) {
    if (_fxSetKey(param, unicos[i].t, unicos[i].v)) { ok++; }
  }
  return ok;
}

function _fxKeySeconds(key) {
  if (key === null || key === undefined) { return NaN; }
  try {
    if (key.seconds !== undefined) { return Number(key.seconds); }
  } catch (e0) {}
  return Number(key);
}

function _fxValueAtTime(param, sec) {
  try { return param.getValueAtTime(_fxTime(sec)); } catch (e0) {}
  try { return param.getValueAtTime(sec); } catch (e1) {}
  return null;
}

function _fxValuesClose(actual, expected) {
  if (actual instanceof Array && expected instanceof Array) {
    if (actual.length !== expected.length) { return false; }
    for (var i = 0; i < actual.length; i++) {
      if (!_fxValuesClose(actual[i], expected[i])) { return false; }
    }
    return true;
  }
  var a = Number(actual), b = Number(expected);
  if (!isFinite(a) || !isFinite(b)) { return String(actual) === String(expected); }
  return Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 0.005);
}

/* setValueAtKey pode nao lancar erro e ainda assim nao gravar nada. O Flash
   so conta como aplicado depois de reler tanto os tempos quanto os valores. */
function _fxApplyKeysVerified(param, cl, keys) {
  var escritos = _fxApplyKeys(param, cl, keys);
  var unicos = _fxKeysUnicos(cl, keys), total = unicos.length;
  if (!escritos) {
    return { ok: false, gravados: 0, total: total, motivo: "nenhum keyframe foi escrito" };
  }
  var existentes = null;
  try { existentes = param.getKeys(); } catch (e0) { existentes = null; }
  if (!existentes || existentes === 0 || existentes.length === undefined) {
    return { ok: false, gravados: 0, total: total, motivo: "o Premiere nao confirmou os keyframes" };
  }
  var confirmados = 0;
  for (var i = 0; i < total; i++) {
    var sec = unicos[i].t, achou = false;
    for (var j = 0; j < existentes.length; j++) {
      if (Math.abs(_fxKeySeconds(existentes[j]) - sec) <= 0.001) { achou = true; break; }
    }
    if (!achou || !_fxValuesClose(_fxValueAtTime(param, sec), unicos[i].v)) {
      return { ok: false, gravados: confirmados, total: total,
        motivo: "o Premiere nao manteve os valores do Flash" };
    }
    confirmados++;
  }
  return { ok: confirmados === total, gravados: confirmados, total: total, motivo: "" };
}

function _fxGetValue(param) {
  if (!param) { return null; }
  try { return param.getValue(); } catch (e0) {}
  return null;
}

function _fxHasExplicitAt(job, alvo, params) {
  return alvo.at !== undefined || alvo.t !== undefined ||
    (alvo.params && alvo.params.at !== undefined) || params.at !== undefined ||
    (_fxNorm(job.ancora) === "playhead" && job.playhead !== undefined);
}

/* Ancora desconhecida caia no meio SEM AVISO NENHUM — um valor velho ou corrompido vindo do
   dock apagava todos os chips na tela e o efeito ia parar no meio do clipe, sem o editor
   entender por que. O comportamento continua o mesmo (o meio e o default historico e o
   Diretor depende dele), mas agora fica dito. */
var FX_ANCORAS = ["", "entrada", "in", "inicio", "meio", "centro", "saida", "out", "fim", "playhead"];

function _fxAncoraConhecida(valor) {
  var nome = _fxNorm(valor), i;
  for (i = 0; i < FX_ANCORAS.length; i++) {
    if (FX_ANCORAS[i] === nome) { return true; }
  }
  return false;
}

function _fxAnchor(job, alvo, params, start, end) {
  var at = NaN;
  if (alvo.at !== undefined) { at = Number(alvo.at); }
  else if (alvo.t !== undefined) { at = Number(alvo.t); }
  else if (alvo.params && alvo.params.at !== undefined) { at = Number(alvo.params.at); }
  else if (params.at !== undefined) { at = Number(params.at); }
  else if (_fxNorm(job.ancora) === "playhead" && job.playhead !== undefined) { at = Number(job.playhead); }
  if (!isNaN(at)) { return _fxClamp(at, start, end); }
  var ancora = _fxNorm(alvo.ancora || params.ancora || job.ancora || "");
  if (ancora === "entrada" || ancora === "in" || ancora === "inicio") { return start; }
  if (ancora === "saida" || ancora === "out" || ancora === "fim") { return end; }
  /* "meio"/"centro" e o caso de ninguem escolher nada caem no centro da janela. Ate hoje o
     meio so acontecia por omissao — nao havia botao para pedi-lo. Agora e escolha do editor. */
  return (start + end) / 2;
}

function _fxWindow(job, alvo, cl, params, fps, durFrames) {
  var start = _fxNum(cl.start.seconds, _fxNum(alvo.start, 0));
  var end = _fxNum(cl.end.seconds, _fxNum(alvo.end, start));
  if (!(end > start)) { end = start + 1 / fps; }
  var dur = Math.min(end - start, Math.max(2 / fps, durFrames / fps));
  var peak = _fxAnchor(job, alvo, params, start, end);
  var w0 = Math.max(start, peak - dur / 2);
  var w1 = Math.min(end, peak + dur / 2);
  if (w1 - w0 < dur && w0 <= start + 0.00001) { w1 = Math.min(end, w0 + dur); }
  if (w1 - w0 < dur && w1 >= end - 0.00001) { w0 = Math.max(start, w1 - dur); }
  var keyPeak = peak;
  // No out, o pico logico coincide com o keyframe neutro final. Reserva o
  // ultimo frame visivel para o pico e mantem o out neutro, sem curva Bezier.
  if (Math.abs(peak - w1) < 0.00001 && w1 > w0) {
    keyPeak = Math.max(w0, w1 - (1 / Math.max(1, fps)));
  }
  return { start: w0, peak: peak, keyPeak: keyPeak, end: w1, clipStart: start, clipEnd: end };
}

function _fxTriplet(win, a, b, c) {
  var peak = (win.keyPeak === undefined) ? win.peak : win.keyPeak;
  return [{ t: win.start, v: a }, { t: peak, v: b }, { t: win.end, v: c }];
}

function _fxRepeatedPulse(win, base, peak, count) {
  count = Math.max(1, Math.min(4, Math.round(count || 1)));
  var out = [], span = Math.max(0.0001, win.end - win.start), period = span / count;
  var peakAtStart = Math.abs(win.peak - win.start) < 0.0001;
  var peakAtEnd = Math.abs(win.peak - win.end) < 0.0001;
  var i;
  if (peakAtStart) {
    for (i = 0; i < count; i++) {
      out.push({ t: win.start + i * period, v: peak });
      out.push({ t: win.start + (i + 0.5) * period, v: base });
    }
    out.push({ t: win.end, v: base });
    return out;
  }
  if (peakAtEnd) {
    var pulseEnd = (win.keyPeak !== undefined && win.keyPeak < win.end) ? win.keyPeak : win.end;
    var pulseSpan = Math.max(0.0001, pulseEnd - win.start);
    var pulsePeriod = pulseSpan / count;
    out.push({ t: win.start, v: base });
    for (i = 0; i < count; i++) {
      out.push({ t: win.start + (i + 0.5) * pulsePeriod, v: base });
      out.push({ t: win.start + (i + 1) * pulsePeriod, v: peak });
    }
    if (pulseEnd < win.end) { out.push({ t: win.end, v: base }); }
    return out;
  }
  for (i = 0; i < count; i++) {
    out.push({ t: win.start + i * period, v: base });
    out.push({ t: win.start + (i + 0.5) * period, v: peak });
  }
  out.push({ t: win.end, v: base });
  return out;
}

/* Degraus sem depender da interpolacao Hold (que varia entre hosts): repete o
   valor ate uma fracao de frame antes da troca e muda no frame seguinte. */
function _fxSteppedKeys(win, fps, stepFrames, values) {
  var step = Math.max(1, Math.round(stepFrames || 1)) / Math.max(1, fps);
  var eps = Math.min(step / 10, 0.001 / Math.max(1, fps));
  var out = [], t = win.start, idx = 0, current = values[0];
  out.push({ t: t, v: current });
  while (t + step < win.end - 0.00001) {
    var next = t + step;
    out.push({ t: Math.max(t, next - eps), v: current });
    idx = (idx + 1) % values.length;
    current = values[idx];
    out.push({ t: next, v: current });
    t = next;
  }
  out.push({ t: win.end, v: values[0] });
  return out;
}

var FX_LUMETRI = {
  id: "Lumetri", matches: ["AE.ADBE Lumetri"],
  names: ["Cor de Lumetri", "Lumetri Color", "Color de Lumetri"]
};
var FX_LEVELS = {
  id: "Levels", matches: ["PR.ADBE Levels"],
  names: ["N\u00edveis", "Levels", "Niveles"]
};
var FX_CHROMATIC = {
  id: "VR Chromatic Aberrations", matches: ["AE.Mettle SkyBox Chromatic Aberrations"],
  names: ["Desvios crom\u00e1ticos para VR", "VR Chromatic Aberrations",
          "Aberraciones crom\u00e1ticas de VR"]
};
var FX_TRANSFORM = {
  /* O PP 26.2 batiza o Transformar de "AE.ADBE Geometry2". Com so o matchName antigo
     aqui, o reconhecimento do componente recem-adicionado dependia do nome exibido
     (que muda com o idioma do Premiere) para nao falhar. Os dois entram. */
  id: "Transform", matches: ["AE.ADBE Geometry2", "AE.ADBE Geometry"],
  names: ["Transformar", "Transform", "Transformaci\u00f3n"]
};
var FX_BASIC_3D = {
  id: "Basic 3D", matches: ["AE.ADBE Basic 3D"],
  names: ["3D b\u00e1sico", "Basic 3D", "3D b\u00e1sico"]
};
var FX_VR_GLITCH = {
  id: "VR Digital Glitch", matches: ["AE.Mettle SkyBox Digital Glitch"],
  names: ["Anomalia digital para VR", "VR Digital Glitch", "Fallo digital de VR"]
};
var FX_MOSAIC = {
  id: "Mosaic", matches: ["AE.ADBE Mosaic"],
  names: ["Mosaico (herdado)", "Mosaic (Legacy)", "Mosaico", "Mosaic"]
};
var FX_NOISE = {
  id: "Noise", matches: ["AE.ADBE Noise2"],
  names: ["Ru\u00eddo (herdado)", "Noise (Legacy)", "Ru\u00eddo", "Noise"]
};
var FX_OPACITY = {
  id: "Opacity", matches: ["AE.ADBE Opacity"],
  names: ["Opacidade", "Opacity", "Opacidad"]
};
var FX_DIRECTIONAL_BLUR = {
  id: "Directional Blur", matches: ["AE.ADBE Motion Blur"],
  names: ["Desfoque direcional (herdado)", "Directional Blur (Legacy)",
          "Desfoque direcional", "Directional Blur"]
};
var FX_GLOW = {
  id: "Glow", matches: ["AE.Impact_Wonder_Glow_FX", "AE.Mettle SkyBox Glow"],
  names: ["Brilho maravilhoso", "Wonder Glow", "Brilho para VR", "VR Glow"]
};

var FX_AUTO_BIN = "DECUPA.VIDEO \u25b8 FX (auto)";
/* O prefixo faz parte do contrato de seguranca da limpeza. A pasta so organiza;
   o nome do item e que prova que ele nasceu deste modulo. */
var FX_AUTO_PREFIX = "[DECUPA.VIDEO-FX-AUTO:v1] ";
var FX_TRASH_PREFIX = "[DECUPA.VIDEO-FX-AUTO:v1] LIXEIRA ";
var FX_TRASH_SEQ = 0;

function _fxIsBin(item) {
  try {
    if (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) { return true; }
  } catch (e0) {}
  try {
    var t = String(item.type).toUpperCase();
    return t === "BIN" || t === "2";
  } catch (e1) {}
  return false;
}

function _fxAutoBin(create) {
  var root = null;
  try { root = app.project.rootItem; } catch (e0) {}
  if (!root) { return null; }
  for (var i = 0; i < root.children.numItems; i++) {
    try {
      if (String(root.children[i].name) === FX_AUTO_BIN && _fxIsBin(root.children[i])) {
        return root.children[i];
      }
    } catch (e1) {}
  }
  if (!create) { return null; }
  try {
    var made = root.createBin(FX_AUTO_BIN);
    if (made) { return made; }
  } catch (e2) {}
  for (i = 0; i < root.children.numItems; i++) {
    try {
      if (String(root.children[i].name) === FX_AUTO_BIN && _fxIsBin(root.children[i])) {
        return root.children[i];
      }
    } catch (e3) {}
  }
  return null;
}

function _fxOwnedArtifact(item) {
  if (!item || _fxIsBin(item)) { return false; }
  try { return String(item.name || "").indexOf(FX_AUTO_PREFIX) === 0; }
  catch (e0) { return false; }
}

function _fxUsedNodeIds() {
  var usados = {};
  var seqs = null, nseq = 0;
  try { seqs = app.project.sequences; nseq = Number(seqs.numSequences); } catch (e0) {}
  if (!seqs || !(nseq >= 0)) { return usados; }
  for (var s = 0; s < nseq; s++) {
    var seq = null;
    try { seq = seqs[s]; } catch (e1) {}
    if (!seq) { continue; }
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var clips = seq.videoTracks[t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        var nid = "";
        try { nid = String(clips[c].projectItem.nodeId || ""); } catch (e2) {}
        if (nid) { usados[nid] = true; }
      }
    }
  }
  return usados;
}

function _fxProjectItemUsed(item, usados) {
  var wanted = "";
  try { wanted = String(item.nodeId || ""); } catch (e0) {}
  if (!wanted) { return true; }
  if (usados) { return !!usados[wanted]; }
  var seqs = null, nseq = 0;
  try { seqs = app.project.sequences; nseq = Number(seqs.numSequences); } catch (e1) {}
  if (!seqs || !(nseq >= 0)) { return true; }
  for (var s = 0; s < nseq; s++) {
    var seq = null;
    try { seq = seqs[s]; } catch (e2) {}
    if (!seq) { continue; }
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var clips = seq.videoTracks[t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        try {
          if (String(clips[c].projectItem.nodeId || "") === wanted) { return true; }
        } catch (e3) {}
      }
    }
  }
  return false;
}

function _fxProjectHasNodeId(wanted) {
  var root = null;
  try { root = app.project.rootItem; } catch (e0) {}
  if (!wanted || !root) { return true; }
  function walk(parent, depth) {
    if (depth > 40) { return true; }
    var children = null, n = 0;
    try { children = parent.children; n = Number(children.numItems); } catch (e1) { return true; }
    if (!children || !(n >= 0)) { return true; }
    for (var i = 0; i < n; i++) {
      var child = null, id = "";
      try { child = children[i]; id = String(child.nodeId || ""); } catch (e2) { return true; }
      if (!child) { return true; }
      if (id === wanted) { return true; }
      if (_fxIsBin(child) && walk(child, depth + 1)) { return true; }
    }
    return false;
  }
  return walk(root, 0);
}

function _fxProjectHasItem(item) {
  var wanted = "";
  try { wanted = String(item.nodeId || ""); } catch (e0) {}
  return _fxProjectHasNodeId(wanted);
}

function _fxDeleteProjectItem(item, usados) {
  if (!item) { return true; }
  /* Nunca mova nem apague um ProjectItem cuja proveniencia nao seja inequivoca.
     Isso tambem protege contra hosts que devolvam o master no createSubClip. */
  if (!_fxOwnedArtifact(item)) { return false; }
  if (_fxProjectItemUsed(item, usados)) { return false; }
  var wanted = "", root = null;
  try { wanted = String(item.nodeId || ""); root = app.project.rootItem; } catch (e0) {}
  if (!wanted || !root) { return false; }
  /* `ProjectItem.deleteBin()` so apaga PASTAS. Para excluir um subclipe com a
     API CEP, mova-o para uma lixeira inequivocamente criada por este modulo e
     apague a pasta. Nunca use a pasta de organizacao: o nome dela pode existir
     num projeto do editor. */
  var trashName = FX_TRASH_PREFIX + String(new Date().getTime()) + "_" + String(++FX_TRASH_SEQ);
  var trash = null;
  try { trash = root.createBin(trashName); } catch (e1) {}
  if (!trash) {
    for (var i = root.children.numItems - 1; i >= 0; i--) {
      try {
        if (_fxIsBin(root.children[i]) && String(root.children[i].name) === trashName) {
          trash = root.children[i]; break;
        }
      } catch (e2) {}
    }
  }
  if (!trash || !_fxIsBin(trash)) { return false; }
  try { if (String(trash.name) !== trashName) { return false; } } catch (e3) { return false; }
  try { item.moveBin(trash); } catch (e4) {}
  var moved = false;
  try {
    for (i = 0; i < trash.children.numItems; i++) {
      if (String(trash.children[i].nodeId || "") === wanted) { moved = true; break; }
    }
  } catch (e5) {}
  if (!moved) {
    /* A pasta e nossa e so pode ser removida vazia neste ramo. */
    try { if (trash.children.numItems === 0) { trash.deleteBin(); } } catch (e6) {}
    return false;
  }
  try { trash.deleteBin(); } catch (e7) {}
  try { $.sleep(20); } catch (eSleep) {}
  return !_fxProjectHasNodeId(wanted);
}

function _fxCleanAutoBin(removeEmpty) {
  var root = null, owned = [];
  var usados = _fxUsedNodeIds();
  try { root = app.project.rootItem; } catch (e0) {}
  if (!root) { return; }
  /* Procure pela assinatura, nao pela pasta. Isso recupera artefatos que uma
     tentativa anterior moveu para a raiz antes de o host liberar o wrapper. */
  function collect(parent, depth) {
    if (!parent || depth > 40) { return; }
    var children = null, n = 0;
    try { children = parent.children; n = Number(children.numItems); } catch (e1) { return; }
    if (!children || !(n >= 0)) { return; }
    for (var i = n - 1; i >= 0; i--) {
      var child = null;
      try { child = children[i]; } catch (e2) {}
      if (!child) { continue; }
      if (_fxIsBin(child)) { collect(child, depth + 1); }
      else if (_fxOwnedArtifact(child)) { owned.push(child); }
    }
  }
  collect(root, 0);
  for (var i = 0; i < owned.length; i++) {
    if (!_fxProjectItemUsed(owned[i], usados)) { _fxDeleteProjectItem(owned[i], usados); }
  }
  /* Nao apague a pasta vazia: o nome sozinho nao prova que ela foi criada pelo
     VIBE. `removeEmpty` fica no contrato para compatibilidade dos chamadores. */
}

function _fxTrackFree(track, startSec, endSec) {
  try { if (track.isLocked && track.isLocked()) { return false; } } catch (eL) {}
  var clips = null;
  try { clips = track.clips; } catch (e0) {}
  if (!clips) { return false; }
  for (var i = 0; i < clips.numItems; i++) {
    var a = _fxNum(clips[i].start.seconds, 0), b = _fxNum(clips[i].end.seconds, 0);
    if (a < endSec - 0.00001 && b > startSec + 0.00001) { return false; }
  }
  return true;
}

function _fxAddVideoTrack(seq) {
  var before = seq.videoTracks.numTracks;
  try {
    app.enableQE();
    var qseq = qe.project.getActiveSequence();
    try { qseq.addTracks(1, before, 0); }
    catch (e0) { qseq.addTracks(1); }
  } catch (e1) {}
  try {
    seq = app.project.activeSequence;
    if (seq.videoTracks.numTracks > before) { return seq.videoTracks.numTracks - 1; }
  } catch (e2) {}
  return -1;
}

function _fxFreeTrackAbove(seq, minimum, startSec, endSec) {
  for (var i = minimum + 1; i < seq.videoTracks.numTracks; i++) {
    if (_fxTrackFree(seq.videoTracks[i], startSec, endSec)) {
      return { index: i, created: false };
    }
  }
  var added = _fxAddVideoTrack(seq);
  return { index: added, created: added >= 0 };
}

function _fxSpeedValueNormal(raw) {
  var text = String(raw === undefined || raw === null ? "" : raw).replace(",", ".");
  var n = parseFloat(text);
  if (isNaN(n)) { return false; }
  return Math.abs(n - 1) <= 0.001 || Math.abs(n - 100) <= 0.01;
}

function _fxParamVariaNoTempo(param) {
  if (!param) { return true; }
  try {
    if (typeof param.isTimeVarying === "function") { return !!param.isTimeVarying(); }
  } catch (e0) { return true; }
  try {
    if (param.isTimeVarying !== undefined) { return !!param.isTimeVarying; }
  } catch (e1) { return true; }
  /* Sem sinal observavel nao e seguro presumir ausencia de keyframes. */
  return true;
}

function _fxValorPadrao(v, esperado) {
  var esperadoArray = esperado instanceof Array;
  try { esperadoArray = esperadoArray || Object.prototype.toString.call(esperado) === "[object Array]"; } catch (e0) {}
  if (esperadoArray) {
    var valorArray = v instanceof Array;
    try { valorArray = valorArray || Object.prototype.toString.call(v) === "[object Array]"; } catch (e1) {}
    if (!valorArray || v.length < esperado.length) { return false; }
    for (var i = 0; i < esperado.length; i++) {
      var atual = Number(v[i]);
      if (isNaN(atual) || Math.abs(atual - esperado[i]) > 0.001) { return false; }
    }
    return true;
  }
  /* Number(null) e Number("") valem zero em JavaScript. Em um gate de
     preservacao isso seria fail-open justamente nos parametros cujo neutro e
     zero (blend/crop/rotacao). Valor ausente ou vazio nunca prova neutralidade. */
  if (v === null || v === undefined) { return false; }
  if (typeof v === "string" && /^\s*$/.test(v)) { return false; }
  if (esperado === true || esperado === false) {
    return v === esperado || Number(v) === (esperado ? 1 : 0);
  }
  if (typeof esperado === "string") { return _fxNorm(v) === _fxNorm(esperado); }
  if (!(typeof v === "number" || typeof v === "string")) { return false; }
  return !isNaN(Number(v)) && Math.abs(Number(v) - esperado) <= 0.001;
}

function _fxLerParametro(param) {
  try { return { ok: true, valor: param.getValue() }; } catch (e0) {}
  try {
    if (param.value !== undefined) { return { ok: true, valor: param.value }; }
  } catch (e1) {}
  return { ok: false, valor: null };
}

function _fxWHTexto(raw) {
  var m = /(\d{2,6})\s*[x\u00d7]\s*(\d{2,6})/i.exec(String(raw || ""));
  if (!m) { return null; }
  var w = Number(m[1]), h = Number(m[2]);
  return w > 0 && h > 0 ? { w: w, h: h } : null;
}

function _fxSequenceWH() {
  try {
    var seq = app.project.activeSequence, st = seq && seq.getSettings ? seq.getSettings() : null;
    var w = Number(st && st.videoFrameWidth), h = Number(st && st.videoFrameHeight);
    if (w > 0 && h > 0) { return { w: w, h: h }; }
  } catch (e0) {}
  return null;
}

function _fxSourceWH(domClip) {
  var pi = null;
  try { pi = domClip.projectItem; } catch (e0) {}
  if (!pi) { return null; }
  try {
    var raw = pi.getProjectColumnsMetadata ? pi.getProjectColumnsMetadata() : "";
    var cols = raw ? _fxParse(raw) : null;
    if (cols && cols.length !== undefined) {
      for (var i = 0; i < cols.length; i++) {
        var nome = _fxNorm(cols[i].ColumnName || cols[i].columnName || "");
        if (nome.indexOf("video info") < 0 && nome.indexOf("image size") < 0 &&
            nome.indexOf("frame size") < 0 && nome.indexOf("informacoes de video") < 0 &&
            nome.indexOf("tamanho do quadro") < 0 && nome.indexOf("resolucao") < 0) { continue; }
        var wh = _fxWHTexto(cols[i].ColumnValue || cols[i].columnValue || "");
        if (wh) { return wh; }
      }
    }
  } catch (e1) {}
  /* Fallback restrito ao campo XMP de resolucao; nao aceite o primeiro WxH
     arbitrario do metadata, pois poderia ser proxy/thumbnail. */
  try {
    var meta = pi.getProjectMetadata ? String(pi.getProjectMetadata() || "") : "";
    var keys = ["Column.Intrinsic.VideoInfo", "Column.Intrinsic.MediaResolution"];
    for (var k = 0; k < keys.length; k++) {
      var at = meta.indexOf(keys[k]);
      if (at >= 0) {
        var fallback = _fxWHTexto(meta.substring(at, at + 700));
        if (fallback) { return fallback; }
      }
    }
  } catch (e2) {}
  return null;
}

function _fxPontoIntrinsecoNeutro(domClip, chave, valor) {
  if (_fxValorPadrao(valor, [0.5, 0.5])) { return true; }
  var dims = chave === "position" ? _fxSequenceWH() : _fxSourceWH(domClip);
  if (!dims || !valor || valor.length < 2) { return false; }
  var x = Number(valor[0]), y = Number(valor[1]);
  return !isNaN(x) && !isNaN(y) &&
    Math.abs(x - dims.w / 2) <= 0.51 && Math.abs(y - dims.h / 2) <= 0.51;
}

function _fxTipoIntrinseco(comp) {
  var cn = _fxCompName(comp), m = cn.matchName, n = _fxNorm(cn.displayName);
  if (m === "AE.ADBE Motion" || n === "motion" || n === "movimento" || n === "movimiento") {
    return "motion";
  }
  if (m === "AE.ADBE Opacity" || n === "opacity" || n === "opacidade" || n === "opacidad") {
    return "opacity";
  }
  if (m === "AE.ADBE Time Remapping" || n === "time remapping" ||
      n === "remapeamento de tempo" || n === "reasignacion de tiempo") {
    return "time";
  }
  return "";
}

function _fxPadraoParametroIntrinseco(tipo, nome) {
  if (tipo === "motion") {
    if (nome === "position" || nome === "posicao" || nome === "posicion") {
      return { conhecido: true, chave: "position", valor: [0.5, 0.5] };
    }
    if (nome === "anchor point" || nome === "ponto de ancoragem" || nome === "punto de anclaje") {
      return { conhecido: true, chave: "anchor", valor: [0.5, 0.5] };
    }
    if (nome === "scale" || nome === "escala") {
      return { conhecido: true, chave: "scale", valor: 100 };
    }
    if (nome === "scale width" || nome === "largura da escala" || nome === "dimensionar largura" ||
        nome === "ancho de escala") {
      return { conhecido: true, chave: "scale_width", valor: 100 };
    }
    if (nome === "uniform scale" || nome === "escala uniforme" || nome === "dimensionar uniformemente") {
      return { conhecido: true, chave: "uniform_scale", valor: true };
    }
    if (nome === "rotation" || nome === "rotacao" || nome === "rotacion") {
      return { conhecido: true, chave: "rotation", valor: 0 };
    }
    if (nome === "anti flicker filter" || nome === "filtro anti tremulacao" ||
        nome === "filtro anti cintilacao" ||
        nome === "filtro antiparpadeo") {
      return { conhecido: true, chave: "anti_flicker", valor: 0 };
    }
    /* O Motion do Premiere 26.2 inclui os quatro crops intrinsecos. Eles sao
       opcionais entre versoes, mas, quando expostos, so sao neutros em zero. */
    if (nome === "crop left" || nome === "corte a esquerda") {
      return { conhecido: true, chave: "crop_left", valor: 0 };
    }
    if (nome === "crop top" || nome === "corte superior") {
      return { conhecido: true, chave: "crop_top", valor: 0 };
    }
    if (nome === "crop right" || nome === "corte a direita") {
      return { conhecido: true, chave: "crop_right", valor: 0 };
    }
    if (nome === "crop bottom" || nome === "corte inferior") {
      return { conhecido: true, chave: "crop_bottom", valor: 0 };
    }
  } else if (tipo === "opacity") {
    if (nome === "opacity" || nome === "opacidade" || nome === "opacidad") {
      return { conhecido: true, chave: "opacity", valor: 100 };
    }
    if (nome === "blend mode" || nome === "modo de mesclagem" || nome === "modo de fusion") {
      /* Premiere 26.2 exposes two intrinsic Blend Mode parameters on a neutral
         TrackItem in some locales: the writable property reports 18 (Normal)
         while the compatibility property reports 0.  Older releases may also
         return the localized string "Normal". */
      return { conhecido: true, chave: "blend", valor: 18, alternativos: [0, "normal"] };
    }
  } else if (tipo === "time") {
    if (nome === "speed" || nome === "velocidade" || nome === "velocidad") {
      return { conhecido: true, chave: "speed", valor: 100 };
    }
  }
  return { conhecido: false, chave: "", valor: null };
}

/* Um subclipe nasce do ProjectItem e, portanto, nao carrega Motion, Opacity,
   mascaras nem efeitos da ocorrencia na timeline. So autorizamos esse caminho
   quando conseguimos provar que os componentes intrinsecos estao neutros. */
function _fxTratamentoGate(domClip) {
  var comps = null, n = 0;
  try { comps = domClip.components; n = Number(comps.numItems); } catch (e0) {
    return "nao consegui conferir os efeitos e transformacoes";
  }
  if (!comps || !(n > 0)) { return "nao consegui conferir os efeitos e transformacoes"; }
  var intrinsecos = { motion: false, opacity: false };
  for (var i = 0; i < n; i++) {
    var comp = null;
    try { comp = comps[i]; } catch (e1) {}
    if (!comp) { return "tem um componente que nao pude conferir"; }
    var tipo = _fxTipoIntrinseco(comp), cn = _fxCompName(comp);
    if (!tipo) {
      return "tem o efeito/tratamento " + (cn.displayName || cn.matchName || "desconhecido");
    }
    if (tipo === "motion" || tipo === "opacity") { intrinsecos[tipo] = true; }
    var props = null, np = 0;
    try { props = comp.properties; np = Number(props.numItems); } catch (e2) {}
    if (!props || !(np > 0)) {
      /* Um componente nomeado sem propriedades e desconhecido: nao presumir
         neutralidade quando a API nao entregou o que precisamos conferir. */
      return "nao consegui provar que " + (cn.displayName || tipo) + " esta neutro";
    }
    var vistos = {}, requeridos = tipo === "motion"
      ? ["position", "scale", "scale_width", "uniform_scale", "rotation", "anchor", "anti_flicker"]
      : (tipo === "opacity" ? ["opacity", "blend"] : ["speed"]);
    for (var p = 0; p < np; p++) {
      var param = null, nome = "";
      try { param = props[p]; nome = _fxNorm(param.displayName || ""); } catch (e3) {}
      if (!param || !nome) { return "nao consegui conferir um parametro de " + (cn.displayName || tipo); }
      if (_fxParamVariaNoTempo(param)) { return (cn.displayName || tipo) + " tem keyframes"; }
      if (nome.indexOf("mask") >= 0 || nome.indexOf("mascara") >= 0) { return "tem mascara"; }
      var padrao = _fxPadraoParametroIntrinseco(tipo, nome);
      if (!padrao.conhecido) { return "nao consegui provar que " + nome + " esta neutro"; }
      vistos[padrao.chave] = true;
      var lido = _fxLerParametro(param);
      var ehPonto = padrao.chave === "position" || padrao.chave === "anchor";
      var valorNeutro = lido.ok && (ehPonto
        ? _fxPontoIntrinsecoNeutro(domClip, padrao.chave, lido.valor)
        : _fxValorPadrao(lido.valor, padrao.valor));
      if (!valorNeutro && lido.ok && !ehPonto && padrao.alternativos) {
        for (var a = 0; a < padrao.alternativos.length; a++) {
          if (_fxValorPadrao(lido.valor, padrao.alternativos[a])) {
            valorNeutro = true;
            break;
          }
        }
      }
      if (!valorNeutro) {
        return (cn.displayName || tipo) + " foi ajustado";
      }
    }
    for (var r = 0; r < requeridos.length; r++) {
      if (!vistos[requeridos[r]]) {
        return "nao consegui provar que " + (cn.displayName || tipo) + " esta neutro";
      }
    }
  }
  if (!intrinsecos.motion || !intrinsecos.opacity) {
    return "nao consegui conferir todos os componentes intrinsecos";
  }
  return "";
}

function _fxRemapAtivo(comp) {
  var props = null, n = 0, viuSpeed = false;
  try { props = comp.properties; n = Number(props.numItems); } catch (e0) {}
  if (!props || !(n > 0)) { return true; }
  for (var i = 0; i < n; i++) {
    var param = null, nome = "";
    try { param = props[i]; nome = _fxNorm(param.displayName || ""); } catch (e1) {}
    if (!param || _fxParamVariaNoTempo(param)) { return true; }
    if (nome === "speed" || nome === "velocidade" || nome === "velocidad") {
      viuSpeed = true;
      var lido = _fxLerParametro(param);
      if (!lido.ok || !_fxSpeedValueNormal(lido.valor)) { return true; }
    } else {
      return true;
    }
  }
  return !viuSpeed;
}

/* Retorna motivo quando nao podemos reproduzir o tempo do TrackItem por um
   subclip simples. O teste e somente leitura e roda antes de qualquer mutacao. */
function _fxSpeedGate(domClip, qeClip) {
  var nome = "";
  try { nome = String(domClip.name || "").toUpperCase(); } catch (e0) {}
  if (nome.indexOf("[RAMP]") >= 0) { return "tem speed ramp"; }
  try {
    if (typeof domClip.isSpeedReversed !== "function") { return "nao consegui validar o sentido da velocidade"; }
    if (domClip.isSpeedReversed()) { return "esta ao contrario"; }
  } catch (e1) { return "nao consegui validar o sentido da velocidade"; }
  try {
    if (typeof domClip.getSpeed !== "function") { return "nao consegui validar a velocidade"; }
    if (!_fxSpeedValueNormal(domClip.getSpeed())) { return "esta com velocidade alterada"; }
  } catch (e2) { return "nao consegui validar a velocidade"; }
  if (!qeClip) { return "nao consegui validar a velocidade no Premiere"; }
  var qeReverseOk = false, qeReverse = false;
  try {
    if (qeClip.reversed !== undefined) {
      var qr = qeClip.reversed;
      if (qr === true || qr === 1 || qr === "1") { qeReverseOk = true; qeReverse = true; }
      else if (qr === false || qr === 0 || qr === "0") { qeReverseOk = true; qeReverse = false; }
      else { return "nao consegui validar o sentido da velocidade no Premiere"; }
    }
  } catch (e3) { return "nao consegui validar o sentido da velocidade no Premiere"; }
  if (!qeReverseOk) {
    try {
      if (typeof qeClip.isSpeedReversed === "function") {
        qeReverseOk = true; qeReverse = !!qeClip.isSpeedReversed();
      }
    } catch (e4) { return "nao consegui validar o sentido da velocidade no Premiere"; }
  }
  if (!qeReverseOk) { return "nao consegui validar o sentido da velocidade no Premiere"; }
  if (qeReverse) { return "esta ao contrario"; }
  var variable = false;
  try {
    if (qeClip.variableSpeed !== undefined) {
      var qv = qeClip.variableSpeed;
      if (qv === true || qv === 1 || qv === "1") { variable = true; }
      else if (!(qv === false || qv === 0 || qv === "0")) {
        return "nao consegui validar se a velocidade varia";
      }
    }
    if (qeClip.isVariableSpeed !== undefined) {
      var qiv = typeof qeClip.isVariableSpeed === "function"
        ? qeClip.isVariableSpeed() : qeClip.isVariableSpeed;
      if (qiv === true || qiv === 1 || qiv === "1") { variable = true; }
      else if (!(qiv === false || qiv === 0 || qiv === "0")) {
        return "nao consegui validar se a velocidade varia";
      }
    }
  } catch (e5) { return "nao consegui validar se a velocidade varia"; }
  if (variable) { return "tem speed ramp"; }
  var qeSpeedOk = false, qeSpeed = null;
  try {
    if (qeClip.speed !== undefined) { qeSpeedOk = true; qeSpeed = qeClip.speed; }
  } catch (e6) { return "nao consegui validar a velocidade no Premiere"; }
  if (!qeSpeedOk) {
    try {
      if (typeof qeClip.getSpeed === "function") { qeSpeedOk = true; qeSpeed = qeClip.getSpeed(); }
    } catch (e6b) { return "nao consegui validar a velocidade no Premiere"; }
  }
  if (!qeSpeedOk) { return "nao consegui validar a velocidade no Premiere"; }
  if (!_fxSpeedValueNormal(qeSpeed)) { return "esta com velocidade alterada"; }
  var domRemapVisto = false;
  var comps = null, ncomps = 0;
  try {
    comps = domClip.components; ncomps = Number(comps.numItems);
  } catch (e7) { return "nao consegui conferir os componentes temporais"; }
  if (!comps || !(ncomps > 0)) { return "nao consegui conferir os componentes temporais"; }
  for (var i = 0; i < ncomps; i++) {
    try {
      if (!comps[i]) { return "nao consegui conferir os componentes temporais"; }
      var cn = _fxCompName(comps[i]);
      if (!cn.matchName && !cn.displayName) { return "nao consegui conferir os componentes temporais"; }
      if (_fxNorm(cn.matchName).indexOf("time remap") >= 0 ||
          _fxNorm(cn.displayName).indexOf("time remap") >= 0 ||
          _fxNorm(cn.displayName).indexOf("remapeamento de tempo") >= 0) {
        domRemapVisto = true;
        if (_fxRemapAtivo(comps[i])) { return "tem speed ramp"; }
      }
    } catch (e8) { return "nao consegui conferir os componentes temporais"; }
  }
  try {
    if (qeClip.numComponents !== undefined) {
      var nq = Number(qeClip.numComponents);
      if (!(nq >= 0) || (nq > 0 && typeof qeClip.getComponentAt !== "function")) {
        return "nao consegui conferir os componentes temporais no Premiere";
      }
      for (var q = 0; q < nq; q++) {
        var qc = qeClip.getComponentAt(q), qn = "";
        if (!qc) { return "nao consegui conferir os componentes temporais no Premiere"; }
        qn = _fxNorm(String(qc.matchName || "") + " " + String(qc.name || ""));
        if (!qn) { return "nao consegui conferir os componentes temporais no Premiere"; }
        if (!domRemapVisto &&
            (qn.indexOf("time remap") >= 0 || qn.indexOf("remapeamento de tempo") >= 0)) {
          return "tem speed ramp";
        }
      }
    }
  } catch (e9) { return "nao consegui conferir os componentes temporais no Premiere"; }
  return "";
}

function _fxPlacedClip(seq, trackIndex, projectItem, startSec, fps) {
  var clips = seq.videoTracks[trackIndex].clips, wanted = "";
  try { wanted = String(projectItem.nodeId || ""); } catch (e0) {}
  var tol = Math.max(0.003, 0.6 / Math.max(1, fps));
  for (var i = 0; i < clips.numItems; i++) {
    try {
      if (Math.abs(Number(clips[i].start.seconds) - startSec) <= tol &&
          (!wanted || String(clips[i].projectItem.nodeId || "") === wanted)) {
        return { clip: clips[i], track: trackIndex, index: i };
      }
    } catch (e1) {}
  }
  /* A colecao DOM pode recriar wrappers e, em alguns hosts, o TrackItem novo
     reporta por um instante o nodeId do master. A faixa foi validada vazia
     nesta janela, entao um clipe no mesmo frame so pode ser o overlay recem
     colocado. */
  for (i = 0; i < clips.numItems; i++) {
    try {
      if (Math.abs(Number(clips[i].start.seconds) - startSec) <= tol) {
        return { clip: clips[i], track: trackIndex, index: i };
      }
    } catch (e2) {}
  }
  return null;
}

function _fxOverlayName(cl, label, startSec) {
  var base = "Clipe";
  try { base = String(cl.name || cl.projectItem.name || base).replace(/\.[^.]+$/, ""); } catch (e0) {}
  return FX_AUTO_PREFIX + base + " \u25b8 " + label + " " + startSec.toFixed(2) + "s";
}

function _fxNormPath(path) { return String(path || "").replace(/\\/g, "/").toLowerCase(); }

function _fxFindDonorProjectItem(root, donor) {
  if (!root || !donor) { return null; }
  var wantedId = String(donor.nodeId || donor.projectItemId || "");
  var wantedPath = _fxNormPath(donor.orig || donor.path || "");
  function walk(item) {
    if (!item) { return null; }
    var id = "", path = "";
    try { id = String(item.nodeId || ""); } catch (eId) {}
    try { path = _fxNormPath(item.getMediaPath && item.getMediaPath()); } catch (ePath) {}
    if ((wantedId && id === wantedId) || (wantedPath && path === wantedPath)) { return item; }
    try {
      for (var i = 0; item.children && i < item.children.numItems; i++) {
        var found = walk(item.children[i]);
        if (found) { return found; }
      }
    } catch (eChildren) {}
    return null;
  }
  return walk(root);
}

function _fxCreateVideoOnlyOverlay(cl, startSec, endSec, minimumTrack, label, fps, fonte) {
  var seq = app.project.activeSequence;
  if (!seq || !(endSec > startSec)) { throw new Error("janela de overlay invalida"); }
  var projectItem = null, sub = null, placed = null, trackInfo = null;
  try { projectItem = fonte && fonte.projectItem ? fonte.projectItem : cl.projectItem; } catch (e0) {}
  if (!projectItem || !projectItem.createSubClip) { throw new Error("a midia nao aceita subclipe de video"); }
  try {
    /* Cria o item antes de adicionar faixa: uma falha de subclipe/bin nao deixa
       V vazia. Se a faixa nova for inevitavel e uma etapa posterior falhar, o
       retorno avisa porque CEP/QE nao oferece remocao de faixa segura. */
    var sourceIn = fonte ? _fxNum(fonte["in"], NaN) : _fxMediaSec(cl, startSec);
    var sourceOut = fonte ? _fxNum(fonte.out, NaN) : _fxMediaSec(cl, endSec);
    if (!(sourceOut > sourceIn) || Math.abs((sourceOut - sourceIn) - (endSec - startSec)) > 0.001) {
      throw new Error("o take doador nao cobre a duracao inteira do alvo");
    }
    var t0 = _fxTime(sourceIn), t1 = _fxTime(sourceOut);
    var artifactName = _fxOverlayName(projectItem, label, startSec);
    sub = projectItem.createSubClip(artifactName, t0, t1, 0, 1, 0);
    if (!sub) { throw new Error("o Premiere nao criou o subclipe de video"); }
    var masterId = "", subId = "";
    try { masterId = String(projectItem.nodeId || ""); subId = String(sub.nodeId || ""); } catch (eId) {}
    if (sub === projectItem || !masterId || !subId || subId === masterId) {
      throw new Error("o Premiere nao confirmou um subclipe distinto; mantive a midia intacta");
    }
    if (!_fxOwnedArtifact(sub)) {
      throw new Error("o Premiere nao confirmou a proveniencia do subclipe; mantive a midia intacta");
    }
    var bin = _fxAutoBin(true);
    if (!bin) { throw new Error("nao consegui criar a pasta " + FX_AUTO_BIN); }
    try { sub.moveBin(bin); }
    catch (e1) { throw new Error("nao consegui organizar o subclipe em " + FX_AUTO_BIN); }

    trackInfo = _fxFreeTrackAbove(seq, minimumTrack, startSec, endSec);
    if (!trackInfo || trackInfo.index < 0) { throw new Error("nao consegui criar uma faixa de video acima"); }
    var trackIndex = trackInfo.index, primeiraFalha = null;
    try { seq.videoTracks[trackIndex].overwriteClip(sub, startSec); }
    catch (e2) { primeiraFalha = e2; }
    placed = _fxPlacedClip(seq, trackIndex, sub, startSec, fps);
    if (!placed && primeiraFalha) {
      try { seq.videoTracks[trackIndex].overwriteClip(sub, _fxTime(startSec)); }
      catch (e3) { throw new Error("nao consegui colocar o overlay na timeline"); }
      placed = _fxPlacedClip(seq, trackIndex, sub, startSec, fps);
    }
    if (!placed) { throw new Error("o overlay entrou, mas nao foi recuperado"); }
    placed.projectItem = sub;
    placed.start = startSec;
    placed.end = endSec;
    placed.trackCreated = !!trackInfo.created;
    placed.sequence = seq;
    placed.fps = fps;
    return placed;
  } catch (e) {
    var avisos = [], residual = null;
    if (!placed && trackInfo && trackInfo.index >= 0 && sub) {
      try { $.sleep(30); } catch (eSleep) {}
      placed = _fxPlacedClip(seq, trackInfo.index, sub, startSec, fps);
    }
    if (placed) {
      var rollback = _fxRemoveOverlay({ clip: placed.clip, track: trackInfo.index,
        projectItem: sub, start: startSec, end: endSec,
        trackCreated: !!(trackInfo && trackInfo.created), sequence: seq, fps: fps });
      avisos = avisos.concat(rollback.avisos);
      if (!rollback.timelineRemoved) { residual = rollback.overlay; }
    } else if (sub) {
      if (_fxProjectItemUsed(sub)) {
        avisos.push("o subclipe ainda aparece em uso e nao foi apagado");
      } else if (!_fxDeleteProjectItem(sub)) {
        avisos.push("nao consegui apagar o subclipe temporario");
      }
    }
    if (trackInfo && trackInfo.created && !placed) {
      avisos.push("uma faixa de video vazia pode ter ficado; o CEP nao oferece remocao segura de faixa");
    }
    var wrapped = new Error((e && e.message ? e.message : e) +
      (avisos.length ? "; " + avisos.join("; ") : ""));
    wrapped.fxCleanupWarnings = avisos;
    wrapped.fxResidualOverlay = residual;
    throw wrapped;
  }
}

function _fxOverlayStillPresent(overlay) {
  if (!overlay || !overlay.clip) { return false; }
  var seq = overlay.sequence || null, trackIndex = Number(overlay.track), clips = null;
  try { if (!seq) { seq = app.project.activeSequence; } } catch (e0) { return true; }
  if (!seq || !(trackIndex >= 0) || Math.floor(trackIndex) !== trackIndex) { return true; }
  try {
    if (trackIndex >= seq.videoTracks.numTracks) { return false; }
    clips = seq.videoTracks[trackIndex].clips;
  } catch (e1) { return true; }
  if (!clips) { return true; }
  var wanted = "", start = Number(overlay.start), fps = Number(overlay.fps) || 30;
  try { wanted = String(overlay.projectItem.nodeId || ""); } catch (e2) {}
  var tol = Math.max(0.003, 0.6 / Math.max(1, fps));
  for (var i = 0; i < clips.numItems; i++) {
    var cl = null;
    try { cl = clips[i]; } catch (e3) { return true; }
    if (!cl) { return true; }
    if (cl === overlay.clip) { return true; }
    if (!isNaN(start)) {
      try {
        var mesmoInicio = Math.abs(Number(cl.start.seconds) - start) <= tol;
        var mesmoItem = wanted && String(cl.projectItem.nodeId || "") === wanted;
        /* O wrapper novo pode reportar temporariamente o nodeId do master. A
           faixa estava vazia nesta janela; mesmo inicio continua sendo residuo. */
        if (mesmoItem || mesmoInicio) { return true; }
      } catch (e4) { return true; }
    }
  }
  if (!wanted || isNaN(start)) { return true; }
  /* Se o artefato apareceu em outra faixa/sequencia, ele tambem nao foi
     totalmente revertido e nao pode ser apagado do Projeto. */
  return _fxProjectItemUsed(overlay.projectItem);
}

function _fxRemoveOverlay(overlay) {
  var out = { timelineRemoved: true, projectItemRemoved: true, avisos: [], overlay: overlay };
  if (!overlay) { return out; }
  var removeErro = false;
  if (overlay.clip) {
    try { overlay.clip.remove(false, false); }
    catch (e0) { removeErro = true; }
  }
  try { $.sleep(20); } catch (eSleep) {}
  out.timelineRemoved = !_fxOverlayStillPresent(overlay);
  if (!out.timelineRemoved) {
    out.avisos.push("nao consegui confirmar a remocao de um overlay da timeline");
  } else if (removeErro) {
    out.avisos.push("o Premiere informou erro ao remover o overlay, mas confirmei que ele saiu da timeline");
  }
  try {
    if (!out.timelineRemoved) {
      out.projectItemRemoved = false;
    } else if (_fxProjectItemUsed(overlay.projectItem)) {
      out.projectItemRemoved = false;
      out.avisos.push("o subclipe temporario ainda aparece em uso");
    } else if (!_fxDeleteProjectItem(overlay.projectItem)) {
      out.projectItemRemoved = false;
      out.avisos.push("nao consegui apagar um subclipe temporario");
    }
  } catch (e1) {
    out.projectItemRemoved = false;
    out.avisos.push("nao consegui confirmar a limpeza do subclipe temporario");
  }
  if (overlay.trackCreated && out.timelineRemoved) {
    out.avisos.push("uma faixa de video vazia pode ter ficado; o CEP nao oferece remocao segura de faixa");
  }
  return out;
}

function _fxSetScreenOpacity(cl, opacity, keys) {
  var comp = _fxFindComponent(cl, FX_OPACITY);
  if (!comp) { return false; }
  var op = _fxParam(comp, 0, ["Opacity", "Opacidade", "Opacidad"]);
  var blend = _fxParam(comp, 1, ["Blend Mode", "Modo de mesclagem", "Modo de fusion"]);
  var okBlend = _fxSetStatic(blend, 22);
  var okOpacity = keys ? _fxApplyKeys(op, cl, keys) > 0 : _fxSetStatic(op, opacity);
  return !!(okBlend && okOpacity);
}

/* Uma frase honesta sobre a cadeia de tentativas do Flash. `tentativas` e
   [{nome, gravados, total, ok, entrou, removido}] na ordem tentada. Regras:
   nao fala nada quando a primeira tentativa confirmou tudo; quando alguma
   confirmou, diz COM O QUE aplicou; quando nada confirmou, nao promete
   aplicacao nenhuma; e componente que entrou e nao saiu e SEMPRE denunciado
   (orfao calado foi exatamente o bug reprovado ao vivo em 17/08). */
function _fxResumoFlash(tentativas) {
  var aplicou = null, falharam = [], sairam = [], ficaram = [], i, t;
  for (i = 0; i < tentativas.length; i++) {
    t = tentativas[i];
    if (!t) { continue; }
    if (t.gravados > 0) { aplicou = t; continue; }
    if (!t.entrou) { continue; }
    falharam.push(t.nome);
    if (t.removido) { sairam.push(t.nome); } else { ficaram.push(t.nome); }
  }
  var parcial = !!(aplicou && aplicou.ok === false);
  if (!falharam.length) {
    /* Achado ao vivo (R5-14): confirmar so parte dos pontos ainda e uma
       alteracao real no clipe -- dizer "nao deu" ali seria mentira. */
    if (!parcial) { return ""; }
    return "confirmei s\u00f3 parte dos valores do Flash (" + aplicou.gravados +
      " de " + aplicou.total + " pontos) \u2014 o clipe foi alterado mesmo assim";
  }
  /* A ordem das frases e requisito, nao estilo: a recusa inline passa por
     erroLeigo (livre.js:371), que corta em 120 caracteres, e fxAplicar ainda
     prefixa "V3 @ 0.000s: ". Reprovado ao vivo em 17/08 com o aviso mais
     importante -- QUAL componente sobrou no clipe -- morrendo no "...". O que
     o editor precisa para agir vem primeiro; o porque tecnico vem depois e
     pode ser cortado sem prejuizo. */
  var cabeca = "";
  if (ficaram.length) {
    cabeca = "ATEN\u00c7\u00c3O: sobrou no clipe " + ficaram.join(", ") + " (n\u00e3o consegui tirar); ";
  }
  var txt;
  if (aplicou) {
    txt = "apliquei o Flash com " + aplicou.nome;
    if (parcial) {
      txt += " (s\u00f3 " + aplicou.gravados + " de " + aplicou.total + " pontos confirmados)";
    }
    if (sairam.length) {
      txt += "; " + sairam.join(", ") + " n\u00e3o confirmou e saiu do clipe";
    }
  } else {
    txt = "Flash n\u00e3o aplicado";
    if (!ficaram.length) { txt += "; o clipe ficou como estava"; }
    txt += " (o Premiere n\u00e3o confirmou os keyframes em " + falharam.join(" nem em ") + ")";
  }
  return cabeca + txt;
}

/* Uma tentativa de base do Flash: adiciona o efeito, escreve os keyframes e
   confere. Se nao confirmou NADA, a tentativa se desfaz na hora -- antes da
   proxima -- para nunca somar lixo no clipe do editor. */
function _fxTentativaBaseFlash(ctx, spec, indice, nomes, keys) {
  var add = _fxAdicionarRemovivel(ctx, spec), nome = spec.names[0];
  if (!add) { return { nome: nome, gravados: 0, entrou: false, removido: true }; }
  var check = _fxApplyKeysVerified(_fxParam(add.comp, indice, nomes), ctx.cl, keys);
  if (check.gravados > 0) {
    return { nome: nome, gravados: check.gravados, total: check.total,
      ok: check.ok, entrou: true, removido: false, comp: add.comp };
  }
  return { nome: nome, gravados: 0, total: check.total, ok: false, entrou: true,
    motivo: check.motivo, removido: _fxRemoverAdicionado(ctx, add) };
}

function _fxRecipeFlashCore(ctx) {
  var params = ctx.params, preset = ctx.preset, strength = ctx.strength;
  // Requisito visual do beta: o pico precisa ler como clarão, não apenas uma
  // correção sutil. Estes valores são o fallback quando Levels não responde.
  var peakExposure = preset === "suave" ? 2.5 : (preset === "cromatico" ? 4.5 : 4.0);
  peakExposure = _fxNum(params.exposure, peakExposure) * strength;
  var tentativas = [], base = null, i;

  // A assinatura visual preferida do produto é o brilho de Levels. Lumetri
  // continua como fallback seguro apenas quando o Premiere não confirma os
  // keyframes de Input White nesta instalação/idioma.
  var minWhite = _fxNum(params.input_white,
    preset === "suave" ? 125 : (preset === "cromatico" ? 30 : 25));
  minWhite = 255 - ((255 - minWhite) * strength);
  var levels = _fxTentativaBaseFlash(ctx, FX_LEVELS, 1,
    ["RGB Input White", "Branco de entrada RGB", "Blanco de entrada RGB"],
    _fxTriplet(ctx.win, 255, minWhite, 255));
  tentativas.push(levels);
  if (levels.gravados > 0) { base = levels; }

  if (!base) {
    var lumetri = _fxTentativaBaseFlash(ctx, FX_LUMETRI, 19,
      ["Exposure", "Exposi\u00e7\u00e3o", "Exposicion"],
      _fxTriplet(ctx.win, 0, peakExposure, 0));
    tentativas.push(lumetri);
    if (lumetri.gravados > 0) { base = lumetri; }
  }

  var resumo = _fxResumoFlash(tentativas);
  if (resumo) { ctx.estado.avisos.push(resumo); }
  for (i = 0; i < tentativas.length; i++) {
    if (tentativas[i].entrou && tentativas[i].gravados === 0 && !tentativas[i].removido) {
      ctx.estado.residuo = true;
    }
  }
  /* Sem base confirmada nao entra enfeite nenhum: cromatismo e desfoque
     sozinhos nao sao um flash, sao alteracao permanente da imagem que o
     editor nao pediu. Nada confirmou => o clipe fica como estava. */
  if (!base) { return false; }
  if (base.ok === false) { ctx.estado.residuo = true; }

  var cromatismo = _fxClamp(_fxNum(params.cromatismo,
    preset === "cromatico" ? 65 : 0), 0, 100);
  var chrom = cromatismo > 0 || params.chromatic === true || params.cromatico === true;
  if (chrom) {
    var cc = _fxAdicionarRemovivel(ctx, FX_CHROMATIC);
    if (cc) {
      var red = _fxParam(cc.comp, 5, ["Red", "Vermelho", "Rojo"]);
      var blue = _fxParam(cc.comp, 7, ["Blue", "Azul"]);
      var amount = _fxNum(params.chromatic_amount, 10 * (cromatismo / 100)) * strength;
      var cr = _fxApplyKeysVerified(red, ctx.cl, _fxTriplet(ctx.win, 0, -amount, 0));
      var cb = _fxApplyKeysVerified(blue, ctx.cl, _fxTriplet(ctx.win, 0, amount, 0));
      if (!(cr.gravados || cb.gravados)) {
        if (_fxRemoverAdicionado(ctx, cc)) {
          ctx.estado.avisos.push("o desvio crom\u00e1tico n\u00e3o aceitou keyframe; tirei do clipe");
        } else {
          ctx.estado.residuo = true;
          ctx.estado.avisos.push("desvio crom\u00e1tico entrou sem keyframes e n\u00e3o consegui tirar do clipe");
        }
      }
    }
  }
  var blur = _fxAdicionarRemovivel(ctx, FX_DIRECTIONAL_BLUR);
  if (blur) {
    var direction = _fxParam(blur.comp, 0, ["Direction", "Direcao", "Direcci\u00f3n"]);
    var distance = _fxParam(blur.comp, 1,
      ["Blur Length", "Distance", "Distancia", "Dist\u00e2ncia"]);
    var peakBlur = preset === "suave" ? 12 : (preset === "cromatico" ? 55 : 35);
    peakBlur = _fxNum(params.desfoque, peakBlur) * strength;
    _fxSetStatic(direction, _fxNum(params.direcao, 90));
    var db = _fxApplyKeysVerified(distance, ctx.cl, _fxTriplet(ctx.win, 0, peakBlur, 0));
    if (!db.gravados) {
      if (_fxRemoverAdicionado(ctx, blur)) {
        ctx.estado.avisos.push("o desfoque direcional n\u00e3o aceitou keyframe; " +
          "tirei do clipe (borr\u00e3o fixo seria pior)");
      } else {
        ctx.estado.residuo = true;
        ctx.estado.avisos.push("desfoque direcional entrou sem keyframes e n\u00e3o consegui tirar do clipe");
      }
    }
  }
  return true;
}

function _fxRecipeFlash(ctx) {
  /* CEP consegue criar um subclipe da midia-fonte, mas nao clona Motion,
     mascaras ou a pilha de efeitos do TrackItem. Flash atua diretamente na
     ocorrencia tratada para nunca trocar silenciosamente a imagem do editor. */
  var speedGate = _fxSpeedGate(ctx.cl, ctx.qcl);
  if (speedGate) {
    ctx.estado.avisos.push("flash recusado porque o clipe " + speedGate +
      "; o CEP nao mapeia keyframes com seguranca nesse tempo");
    return false;
  }
  ctx.estado.modo = "direto_no_trackitem";
  return _fxRecipeFlashCore(ctx);
}

function _fxRecipeGlow(ctx) {
  var comp = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_GLOW, ctx.estado);
  if (!comp) { return false; }
  var match = _fxCompName(comp).matchName;
  var presetIntensity = ctx.preset === "suave" ? 35 : (ctx.preset === "neon" ? 90 : 60);
  var presetSize = ctx.preset === "suave" ? 25 : (ctx.preset === "neon" ? 28 : 50);
  var highlights = ctx.preset === "suave" ? 55 : (ctx.preset === "neon" ? 75 : 45);
  var intensity = _fxClamp(_fxNum(ctx.params.intensidade_glow,
    _fxNum(ctx.job.intensidade, presetIntensity)), 0, 100);
  var size = _fxClamp(_fxNum(ctx.params.tamanho, presetSize), 1, 100);
  highlights = _fxClamp(_fxNum(ctx.params.realces, highlights), 0, 100);
  var ok = 0;
  if (match === "AE.Impact_Wonder_Glow_FX") {
    ok += _fxSetStatic(_fxParam(comp, 4, ["Intensity", "Intensidade"]), intensity) ? 1 : 0;
    ok += _fxSetStatic(_fxParam(comp, 5, ["Highlights Only", "Apenas os destaques", "Realces"]), highlights) ? 1 : 0;
    ok += _fxSetStatic(_fxParam(comp, 6, ["Size", "Tamanho"]), size) ? 1 : 0;
    if (ctx.preset === "neon") {
      _fxSetStatic(_fxParam(comp, 13, ["Vibrance", "Vibracao", "Vibração"]), 160);
    }
  } else {
    ok += _fxSetStatic(_fxParam(comp, 4, ["Threshold", "Limite", "Limiar"]), highlights / 100) ? 1 : 0;
    ok += _fxSetStatic(_fxParam(comp, 5, ["Radius", "Raio"]), size) ? 1 : 0;
    ok += _fxSetStatic(_fxParam(comp, 6, ["Intensity", "Intensidade"]), intensity / 50) ? 1 : 0;
    if (ctx.preset === "neon") {
      _fxSetStatic(_fxParam(comp, 7, ["Saturation", "Saturacao", "Saturação"]), 1.6);
    }
  }
  if (!ok) { ctx.estado.avisos.push("Glow foi adicionado, mas os parametros nao aceitaram os valores"); }
  return ok > 0;
}

function _fxRecipeBounce(ctx) {
  var comp = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_TRANSFORM, ctx.estado);
  if (!comp) { return false; }
  var peak = ctx.preset === "suave" ? 115 : (ctx.preset === "forte" ? 165 : 150);
  peak = 100 + ((_fxNum(ctx.params.scale, peak) - 100) * ctx.strength);
  var rotation = ctx.preset === "suave" ? 0.8 : (ctx.preset === "forte" ? 3 : 1.5);
  rotation = _fxNum(ctx.params.rotation, rotation) * ctx.strength;
  var repeats = Math.max(1, Math.min(4, Math.round(_fxNum(ctx.params.repeticoes, 1))));
  var h = _fxParam(comp, 3, ["Scale Height", "Altura da escala", "Altura de escala"]);
  var w = _fxParam(comp, 4, ["Scale Width", "Largura da escala", "Anchura de escala"]);
  var r = _fxParam(comp, 7, ["Rotation", "Rota\u00e7\u00e3o", "Rotacion"]);
  var useComp = _fxParam(comp, 9, ["Use Composition Shutter Angle", "Usar o angulo do obturador"]);
  var shutter = _fxParam(comp, 10, ["Shutter Angle", "Angulo do obturador"]);
  _fxSetStatic(useComp, false);
  _fxSetStatic(shutter, _fxNum(ctx.params.shutter, 360));
  var ok = 0;
  ok += _fxApplyKeys(h, ctx.cl, _fxRepeatedPulse(ctx.win, 100, peak, repeats));
  ok += _fxApplyKeys(w, ctx.cl, _fxRepeatedPulse(ctx.win, 100, peak, repeats));
  ok += _fxApplyKeys(r, ctx.cl, _fxRepeatedPulse(ctx.win, 0, rotation, repeats));
  if (!ok) { ctx.estado.avisos.push("Transform foi adicionado, mas os keyframes falharam"); }
  return ok > 0;
}

function _fxMosaicNoise(ctx) {
  var mosaic = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_MOSAIC, ctx.estado);
  var noise = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_NOISE, ctx.estado);
  var ok = 0;
  var texture = _fxClamp(_fxNum(ctx.params.textura, 50), 0, 100) / 100;
  if (mosaic) {
    var mh = _fxParam(mosaic, 0, ["Horizontal Blocks", "Blocos horizontais"]);
    var mv = _fxParam(mosaic, 1, ["Vertical Blocks", "Blocos verticais"]);
    var blocks = Math.max(2, Math.round(_fxNum(ctx.params.blocks, 50 + 350 * texture) * ctx.strength));
    ok += _fxApplyKeys(mh, ctx.cl, _fxTriplet(ctx.win, 1, blocks, 1));
    ok += _fxApplyKeys(mv, ctx.cl, _fxTriplet(ctx.win, 1, blocks, 1));
  }
  if (noise) {
    var amount = _fxParam(noise, 0, ["Amount of Noise", "Quantidade de ruido", "Noise"]);
    var peakNoise = _fxNum(ctx.params.noise, 50 * texture) * ctx.strength;
    ok += _fxApplyKeys(amount, ctx.cl, _fxTriplet(ctx.win, 0, peakNoise, 0));
    _fxSetStatic(_fxParam(noise, 1, ["Use Color Noise", "Ruido colorido"]), false);
  }
  return ok > 0;
}

function _fxRecipeGlitch(ctx) {
  if (ctx.preset === "vhs") { return _fxMosaicNoise(ctx); }
  var comp = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_VR_GLITCH, ctx.estado);
  if (!comp) {
    ctx.estado.avisos.push("VR Digital Glitch indisponivel; usando Mosaic + Noise");
    return _fxMosaicNoise(ctx);
  }
  var master = _fxParam(comp, 7, ["Master Amplitude", "Amplitude mestre", "Amplitud maestra"]);
  var color = _fxParam(comp, 9, ["Color Distortion", "Distor\u00e7\u00e3o de cor", "Distorsion de color"]);
  var geomX = _fxParam(comp, 10, ["Geometry Distortion X", "Geom X"]);
  var complexity = _fxParam(comp, 13, ["Complexity", "Complexidade", "Complejidad"]);
  var rate = _fxParam(comp, 14, ["Distortion Rate", "Taxa de distor\u00e7\u00e3o"]);
  var noise = _fxParam(comp, 31, ["Noise Strength", "Noise intensity", "Intensidade de ruido"]);
  var amplitude = _fxNum(ctx.params.amplitude, 100) * ctx.strength;
  var texture = _fxClamp(_fxNum(ctx.params.textura, ctx.preset === "prisma" ? 45 : 25), 0, 100) / 100;
  var colorValue = _fxNum(ctx.params.color_distortion, ctx.preset === "prisma" ? 50 : 100) * ctx.strength;

  /* BUG QUE ESTE EFEITO SEMPRE TEVE (medido no PP 26.2, componente recem-criado):
     o VR Digital Glitch nasce com os GRUPOS desligados \u2014
       [8]  "Distorcao" = false  -> governa cor, geometria, complexidade, taxa, evolucao
       [30] "Ruido"     = false  -> governa a intensidade de ruido
     Tudo o que se escrevia abaixo caia no vazio: o efeito aparecia na pilha do clipe e
     NAO mudava um pixel. Ligar os grupos e o que faz o glitch existir de verdade. */
  var ligaDistorcao = _fxParam(comp, 8, ["Distortion", "Distor\u00e7\u00e3o", "Distorsion"]);
  var ligaRuido = _fxParam(comp, 30, ["Noise", "Ru\u00eddo", "Ruido"]);
  /* Se o grupo Distorcao NAO liga, nao existe glitch \u2014 e sem conferir a escrita a receita
     devolveria "ok" para um efeito que nao muda um pixel (era exatamente este o bug). */
  if (!_fxSetStatic(ligaDistorcao, true)) {
    ctx.estado.avisos.push("VR Digital Glitch recusou ligar a Distorcao; usando Mosaic + Noise");
    return _fxMosaicNoise(ctx);
  }
  if (ctx.preset === "pulso" && !_fxSetStatic(ligaRuido, true)) {
    ctx.estado.avisos.push("VR Digital Glitch recusou ligar o Ruido; o glitch sai sem granulado");
  }

  _fxSetStatic(color, colorValue);
  _fxSetStatic(geomX, 0);
  _fxSetStatic(complexity, 1 + texture);
  _fxSetStatic(rate, 0);
  if (ctx.preset === "pulso") {
    _fxSetStatic(noise, _fxNum(ctx.params.noise, 50 * texture) * ctx.strength);
  }
  var ok = _fxApplyKeys(master, ctx.cl, _fxTriplet(ctx.win, 0, amplitude, 0));
  if (!ok) {
    ctx.estado.avisos.push("VR Digital Glitch sem Master Amplitude gravavel; usando Mosaic + Noise");
    return _fxMosaicNoise(ctx);
  }
  return true;
}

function _fxFlickerKeys(win, values) {
  var out = [], span = win.end - win.start;
  if (values.length === 1) { return [{ t: win.peak, v: values[0] }]; }
  for (var i = 0; i < values.length; i++) {
    out.push({ t: win.start + span * (i / (values.length - 1)), v: values[i] });
  }
  return out;
}

function _fxRecipeFlicker(ctx) {
  var stepFrames = Math.max(1, Math.min(6, Math.round(_fxNum(ctx.params.passo_frames, 2))));
  if (ctx.preset === "skip") {
    var opComp = _fxFindComponent(ctx.cl, FX_OPACITY);
    if (!opComp) { ctx.estado.avisos.push("componente Opacity nao encontrado"); return false; }
    ctx.estado.reutilizados.push("Opacity");
    var opacity = _fxParam(opComp, 0, ["Opacity", "Opacidade", "Opacidad"]);
    // captura o valor ESTATICO de antes (quase sempre 100, mas pode nao ser
    // se outra ferramenta ja mexeu nesta Opacidade) -- e o que fxDesfazerOpacidade
    // devolve depois, ja que essa escrita (componente reaproveitado, nao
    // adicionado) nao entra na pilha de Undo do Premiere (ver _fxOutUndoavel).
    var valorAntesOpacidade = _fxNum(opacity && opacity.getValue ? opacity.getValue() : null, 100);
    var floor = 100 - (100 * ctx.strength);
    var okOp = _fxApplyKeys(opacity, ctx.cl,
      _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [100, floor]));
    if (okOp > 0) { ctx.estado.desfazer = { tipo: "opacidade", valor: valorAntesOpacidade }; }
    return okOp > 0;
  }
  if (ctx.preset === "flip") {
    /* Scale Width negativo e recusado no PP 26.2. Basic 3D gira no eixo
       vertical e entrega o mesmo espelhamento temporal sem cortar o clipe. */
    var basic = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_BASIC_3D, ctx.estado);
    if (basic) {
      var swivel = _fxParam(basic, 0, ["Swivel", "Rota\u00e7\u00e3o", "Rotacion"]);
      var ok3d = _fxApplyKeys(swivel, ctx.cl,
        _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [0, 180]));
      if (ok3d) { return true; }
      ctx.estado.avisos.push("Basic 3D nao aceitou a rotacao temporal; tentando Transform");
    }
  }
  var comp = _fxEnsureComponent(ctx.cl, ctx.qcl, FX_TRANSFORM, ctx.estado);
  if (!comp) { return false; }
  var h = _fxParam(comp, 3, ["Scale Height", "Altura da escala"]);
  var w = _fxParam(comp, 4, ["Scale Width", "Largura da escala"]);
  var r = _fxParam(comp, 7, ["Rotation", "Rota\u00e7\u00e3o"]);
  var pos = _fxParam(comp, 1, ["Position", "Posi\u00e7\u00e3o", "Posicion"]);
  var ok = 0;
  if (ctx.preset === "flip") {
    /* Fallback para hosts sem Basic 3D. */
    ok += _fxApplyKeys(h, ctx.cl,
      _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [100, 100]));
    ok += _fxApplyKeys(w, ctx.cl, _fxSteppedKeys(ctx.win, ctx.fps, stepFrames,
      [100, 100 - 200 * ctx.strength]));
    if (!ok) { ctx.estado.avisos.push("flip temporal por Scale Width nao e aceito neste host"); }
  } else {
    var zoom = 100 + _fxNum(ctx.params.scale_delta, 10) * ctx.strength;
    var rot = _fxNum(ctx.params.rotation, 2) * ctx.strength;
    var scales = [100, zoom];
    ok += _fxApplyKeys(h, ctx.cl, _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, scales));
    ok += _fxApplyKeys(w, ctx.cl, _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, scales));
    var basePos = _fxGetValue(pos);
    if (basePos instanceof Array && basePos.length >= 2) {
      var px = _fxNum(ctx.params.deslocamento, 24) * ctx.strength;
      var p0 = basePos.slice(0), p1 = basePos.slice(0), p2 = basePos.slice(0);
      p1[0] = Number(basePos[0]) + px; p1[1] = Number(basePos[1]) - px * 0.55;
      p2[0] = Number(basePos[0]) - px; p2[1] = Number(basePos[1]) + px * 0.55;
      var posOk = _fxApplyKeys(pos, ctx.cl,
        _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [p0, p1, p2]));
      ok += posOk;
      if (!posOk) { ctx.estado.avisos.push("Position nao aceitou keyframes; mantive scale/rotation"); }
    } else {
      ctx.estado.avisos.push("Position nao devolveu vetor; mantive scale/rotation");
    }
    ok += _fxApplyKeys(r, ctx.cl,
      _fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [0, rot, -rot]));
  }
  return ok > 0;
}

function _fxPreset(familia, raw) {
  var p = _fxNorm(raw);
  if (p === "assin" || p === "assinatura") { p = "assinatura"; }
  if (p === "crom" || p === "chromatic" || p === "cromatico") { p = "cromatico"; }
  var valid = {
    flash: { suave:1, assinatura:1, cromatico:1 },
    glow: { suave:1, bloom:1, neon:1 },
    bounce: { suave:1, assinatura:1, forte:1 },
    glitch: { pulso:1, prisma:1, vhs:1 },
    flicker: { skip:1, flip:1, jitter:1 }
  };
  var defaults = { flash:"assinatura", glow:"bloom", bounce:"assinatura", glitch:"pulso", flicker:"skip" };
  return valid[familia] && valid[familia][p] ? p : defaults[familia];
}

function _fxDefaultFrames(familia, preset) {
  if (familia === "flash") { return preset === "suave" ? 10 : 8; }
  if (familia === "glow") { return 8; }
  if (familia === "bounce") { return 5; }
  if (familia === "glitch") { return preset === "vhs" ? 12 : 10; }
  return 8;
}

function fxAplicar(jobJson) {
  var etapa = "entrada";
  try {
    var job = typeof jobJson === "string" ? _fxParse(jobJson) : jobJson;
    if (!job) { return "ERRO job JSON invalido"; }
    var familia = _fxNorm(job.familia);
    if (!(familia === "flash" || familia === "glow" || familia === "bounce" ||
          familia === "glitch" || familia === "flicker")) {
      return "ERRO familia de efeito invalida: " + familia;
    }
    var alvos = job.alvos || job.targets;
    if (!(alvos instanceof Array) || !alvos.length) { return "ERRO nenhum clipe alvo"; }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERRO sem sequencia ativa"; }
    var fps = _fxNum(job.fps, 0);
    if (!(fps > 0)) {
      try { fps = FX_TICKS_POR_S / Number(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
    }
    if (!(fps > 0)) { fps = 30; }
    var preset = _fxPreset(familia, job.preset || job.variante);
    var durFrames = Math.round(_fxNum(job.dur_frames, _fxNum(job.durFrames, _fxDefaultFrames(familia, preset))));
    if (!(durFrames > 0)) { durFrames = _fxDefaultFrames(familia, preset); }
    var intensidade = _fxClamp(_fxNum(job.intensidade, 100), 0, 100);
    var out = {
      ok: false, familia: familia, preset: preset,
      aplicados: 0, applied: 0, pulados: 0, skipped: 0,
      parcial: false, residuos: 0, avisos: [], resultados: []
    };
    etapa = "QE";
    try { app.enableQE(); } catch (eQ) {}
    var qseq = null;
    try { qseq = qe.project.getActiveSequence(); } catch (eQS) {}
    if (!qseq) { return "ERRO QE indisponivel para adicionar efeitos"; }
    var undoAntes = -1;
    if (familia === "flash") {
      undoAntes = _fxUndoIndice();
      if (!(undoAntes >= 0)) {
        return "ERRO o Premiere nao abriu o historico de Desfazer; nada foi alterado";
      }
    }
    for (var i = 0; i < alvos.length; i++) {
      var alvo = alvos[i] || {};
      var estado = {
        ok: false, track: _fxTrackIndex(alvo.track),
        start: _fxNum(alvo.start, _fxNum(alvo.t0, 0)),
        adicionados: [], reutilizados: [], avisos: []
      };
      etapa = "resolver alvo " + (i + 1);
      if (!(intensidade > 0)) {
        estado.avisos.push("intensidade zero");
        out.pulados++; out.skipped++; out.resultados.push(estado); continue;
      }
      var domRef = _fxDomClip(seq, alvo, fps);
      if (!domRef) {
        estado.avisos.push("clipe nao encontrado na timeline");
        out.pulados++; out.skipped++; out.resultados.push(estado); continue;
      }
      var qcl = _fxQeClip(qseq, domRef, fps);
      var params = _fxMerge(job.params || {}, alvo.params || {});
      var ancoraPedida = alvo.ancora || params.ancora || job.ancora || "";
      if (!_fxAncoraConhecida(ancoraPedida)) {
        estado.avisos.push("ancora desconhecida (" + ancoraPedida + "); apliquei no meio do clipe");
      }
      var win = _fxWindow(job, alvo, domRef.clip, params, fps, durFrames);
      var ctx = {
        job: job, alvo: alvo, cl: domRef.clip, qcl: qcl,
        params: params, preset: preset, strength: intensidade / 100,
        fps: fps, win: win, estado: estado
      };
      etapa = familia + " no alvo " + (i + 1);
      // achado ao vivo (R8-06): Flash pode apagar Glitch/Geometry/Glow
      // pre-existentes (efeitos Mettle SkyBox parecem exclusivos por clipe
      // no proprio Premiere) sem avisar. O codigo nunca chama remove() --
      // a unica forma de nao mentir pro editor e comparar antes/depois e
      // AVISAR quando algo que ja estava la sumiu.
      var snapshotAntes = _fxComponentSnapshot(domRef.clip);
      var ok = false;
      try {
        if (familia === "flash") { ok = _fxRecipeFlash(ctx); }
        else if (familia === "glow") { ok = _fxRecipeGlow(ctx); }
        else if (familia === "bounce") { ok = _fxRecipeBounce(ctx); }
        else if (familia === "glitch") { ok = _fxRecipeGlitch(ctx); }
        else { ok = _fxRecipeFlicker(ctx); }
      } catch (eAlvo) {
        estado.avisos.push("falha ao aplicar: " + (eAlvo && eAlvo.message ? eAlvo.message : eAlvo));
        ok = false;
      }
      try {
        var sumiram = _fxComponentesSumidos(snapshotAntes, _fxComponentSnapshot(domRef.clip));
        if (sumiram.length) {
          estado.componentesRemovidos = sumiram;
          estado.avisos.push("o Premiere tirou " + sumiram.join(", ") +
            " do clipe (efeito pode ser incompativel com o que acabou de entrar)");
        }
      } catch (eDiff) {}
      estado.ok = !!ok;
      if (ok) { out.aplicados++; out.applied++; }
      else {
        out.pulados++; out.skipped++;
        if (estado.adicionados.length) {
          estado.parcial = true;
          estado.residuo = true;
          estado.avisos.push("o Premiere adicionou componente(s) sem concluir; o CEP nao consegue remove-los com seguranca");
        }
      }
      if (estado.residuo) { estado.parcial = true; out.residuos++; }
      for (var w = 0; w < estado.avisos.length; w++) {
        out.avisos.push("V" + (estado.track + 1) + " @ " + estado.start.toFixed(3) + "s: " + estado.avisos[w]);
      }
      out.resultados.push(estado);
    }
    out.ok = out.aplicados > 0;
    out.parcial = (out.aplicados > 0 && out.pulados > 0) || out.residuos > 0;
    if (!out.ok && out.avisos.length) { out.motivo = _fxMotivoComSumico(out.avisos[0], out.resultados); }
    out.undoavel = _fxOutUndoavel(out.resultados);
    if (familia === "flash" && out.ok) {
      var undoDepois = _fxUndoIndice();
      if (undoDepois > undoAntes) {
        out.undo = { sequenceID: String(seq.sequenceID || ""), antes: undoAntes,
          depois: undoDepois,
          limite: Math.min(200, Math.max(4, undoDepois - undoAntes + 2)) };
      } else {
        out.parcial = true;
        out.avisos.push("o Premiere aplicou o Flash, mas nao confirmou o Desfazer completo");
      }
    }
    return "OK " + _fxJson(out);
  } catch (e) {
    return "ERRO [" + etapa + "] " + (e && e.message ? e.message : e);
  }
}

/* Flash abre um passo do historico para cada componente. Este endpoint e o
   gesto atomico do painel: volta exatamente ao indice anterior, mas somente
   enquanto nenhuma mutacao posterior mudou a pilha. */
function fxDesfazerAtomico(reciboJson) {
  var recibo = typeof reciboJson === "string" ? _fxParse(reciboJson) : reciboJson;
  if (!recibo) { return "ERRO recibo de Desfazer invalido; nada foi alterado"; }
  var seq = null;
  try { seq = app.project.activeSequence; } catch (eS) {}
  if (!seq || String(seq.sequenceID || "") !== String(recibo.sequenceID || "")) {
    return "ERRO a timeline mudou; nada foi desfeito";
  }
  var antes = Number(recibo.antes), depois = Number(recibo.depois);
  var atual = _fxUndoIndice();
  if (!(antes >= 0) || !(depois > antes) || atual !== depois) {
    return "ERRO o historico mudou depois do Flash; nada foi desfeito";
  }
  var passos = depois - antes;
  if (!_fxDesfazerAteIndice(antes,
      Math.min(200, Math.max(passos + 2, Number(recibo.limite) || 0)))) {
    return "ERRO o Premiere nao voltou ao ponto anterior; pare e confira a timeline";
  }
  return "OK " + _fxJson({ passos: passos, removidos: 0, residuos: 0 });
}

/* Reversao PROPRIA pro caso que o Premiere nao registra em Undo (ver
   _fxOutUndoavel acima) -- hoje so o Flicker preset "skip" cai nesse caso.
   Repoe o valor de Opacidade ESTATICO capturado ANTES do Flicker escrever
   os keyframes (ctx.estado.desfazer, ver _fxRecipeFlicker) -- mesma tecnica
   usada pra restaurar o clipe manualmente na reprova ao vivo desta
   correcao (setTimeVarying(false)+setValue). So mexe em Opacity; nao
   tenta adivinhar reversao de nenhuma outra familia de efeito. */
function fxDesfazerOpacidade(alvosJson) {
  var etapa = "entrada";
  try {
    var alvos = typeof alvosJson === "string" ? _fxParse(alvosJson) : alvosJson;
    if (!(alvos instanceof Array) || !alvos.length) { return "ERRO nenhum alvo para desfazer"; }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERRO sem sequencia ativa"; }
    etapa = "fps";
    var fps = 0;
    try { fps = FX_TICKS_POR_S / Number(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
    if (!(fps > 0)) { fps = 30; }
    var feitos = 0, avisos = [];
    for (var i = 0; i < alvos.length; i++) {
      etapa = "alvo " + (i + 1);
      var alvo = alvos[i] || {};
      var domRef = _fxDomClip(seq, alvo, fps);
      if (!domRef) { avisos.push("V" + (_fxTrackIndex(alvo.track) + 1) + ": clipe nao encontrado"); continue; }
      var opComp = _fxFindComponent(domRef.clip, FX_OPACITY);
      if (!opComp) { avisos.push("V" + (_fxTrackIndex(alvo.track) + 1) + ": Opacity sumiu"); continue; }
      var opacity = _fxParam(opComp, 0, ["Opacity", "Opacidade", "Opacidad"]);
      if (!opacity) { avisos.push("V" + (_fxTrackIndex(alvo.track) + 1) + ": parametro Opacity nao encontrado"); continue; }
      try {
        try { if (opacity.isTimeVarying && opacity.isTimeVarying()) { opacity.setTimeVarying(false); } }
        catch (eTv) {}
        opacity.setValue(_fxNum(alvo.valor, 100), true);
        feitos++;
      } catch (eSet) {
        avisos.push("V" + (_fxTrackIndex(alvo.track) + 1) + ": " + (eSet && eSet.message ? eSet.message : eSet));
      }
    }
    return "OK " + _fxJson({ ok: feitos > 0, aplicados: feitos, avisos: avisos });
  } catch (e) {
    return "ERRO [" + etapa + "] " + (e && e.message ? e.message : e);
  }
}

/* Cria uma camada da midia-fonte sobre cada alvo para dupla exposicao.
   O gate inteiro acontece antes do primeiro createBin/createSubClip/addTracks:
   um unico clipe tratado ou com tempo nao-linear recusa o lote inteiro. */
function fxExposicaoDupla(jobJson) {
  var etapa = "entrada", created = [];
  try {
    var job = typeof jobJson === "string" ? _fxParse(jobJson) : jobJson;
    if (!job) { return "ERRO job JSON invalido"; }
    var alvos = job.alvos || job.targets;
    if (!(alvos instanceof Array) || !alvos.length) { return "ERRO nenhum clipe alvo"; }
    var doadores = job.doadores;
    if (!(doadores instanceof Array) || doadores.length !== alvos.length) {
      return "ERRO a dupla exposicao precisa de outro take para cada alvo; nada foi alterado";
    }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERRO sem sequencia ativa"; }
    var fps = _fxNum(job.fps, 0);
    if (!(fps > 0)) {
      try { fps = FX_TICKS_POR_S / Number(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
    }
    if (!(fps > 0)) { fps = 30; }
    etapa = "validar fonte";
    try { app.enableQE(); } catch (eQ) {}
    var qseq = null;
    try { qseq = qe.project.getActiveSequence(); } catch (eQS) {}
    if (!qseq) { return "ERRO nao consegui validar a velocidade no Premiere; nada foi alterado"; }
    var refs = [];
    for (var i = 0; i < alvos.length; i++) {
      var alvo = alvos[i] || {}, ref = _fxDomClip(seq, alvo, fps);
      if (!ref) { return "ERRO clipe alvo " + (i + 1) + " nao encontrado; nada foi alterado"; }
      var qcl = _fxQeClip(qseq, ref, fps);
      var gate = _fxSpeedGate(ref.clip, qcl);
      if (!gate) { gate = _fxTratamentoGate(ref.clip); }
      if (gate) {
        return "ERRO nada foi alterado: exposicao dupla recusou V" + (ref.track + 1) + " porque " + gate +
          ". O CEP so criaria midia-fonte, sem clonar o TrackItem tratado";
      }
      var startSec = _fxNum(ref.clip.start.seconds, NaN);
      var endSec = _fxNum(ref.clip.end.seconds, NaN);
      var pi = null;
      try { pi = ref.clip.projectItem; } catch (ePI) {}
      if (!(endSec > startSec) || !pi) {
        return "ERRO V" + (ref.track + 1) + " nao pode virar overlay; nada foi alterado";
      }
      try {
        if (pi.isOffline && pi.isOffline()) {
          return "ERRO V" + (ref.track + 1) + " esta offline; nada foi alterado";
        }
      } catch (eOff) {}
      var donorSpec = doadores[i] || {};
      var donorPi = _fxFindDonorProjectItem(app.project.rootItem, donorSpec);
      if (!donorPi || !donorPi.createSubClip) {
        return "ERRO nao achei o outro take da pool no projeto; nada foi alterado";
      }
      var targetPath = "", donorPath = "";
      try { targetPath = _fxNormPath(pi.getMediaPath && pi.getMediaPath()); } catch (eTP) {}
      try { donorPath = _fxNormPath(donorPi.getMediaPath && donorPi.getMediaPath()); } catch (eDP) {}
      if ((targetPath && donorPath && targetPath === donorPath) || donorPi === pi) {
        return "ERRO a dupla exposicao recusou usar o mesmo take do alvo; nada foi alterado";
      }
      try {
        if (donorPi.isOffline && donorPi.isOffline()) {
          return "ERRO o outro take da pool esta offline; nada foi alterado";
        }
      } catch (eDonorOff) {}
      refs.push({ ref: ref, start: startSec, end: endSec,
        donor: { projectItem: donorPi, "in": donorSpec["in"], out: donorSpec.out,
          nome: donorSpec.nome || donorSpec.src || "outro take" } });
    }

    var preset = _fxNorm(job.preset || "equilibrada");
    var defaultOpacity = preset === "suave" ? 35 : (preset === "intensa" ? 75 : 55);
    var opacity = _fxClamp(_fxNum(job.opacidade,
      _fxNum(job.opacity, defaultOpacity)), 1, 100);
    _fxCleanAutoBin();
    etapa = "criar overlays";
    for (i = 0; i < refs.length; i++) {
      var r = refs[i];
      var overlay = _fxCreateVideoOnlyOverlay(r.ref.clip, r.start, r.end,
        r.ref.track, "DUPLA EXP", fps, r.donor);
      created.push(overlay);
      if (!_fxSetScreenOpacity(overlay.clip, opacity, null)) {
        throw new Error("Screen/Opacity nao ficou gravavel em V" + (overlay.track + 1));
      }
      var actualEnd = _fxNum(overlay.clip.end.seconds, overlay.end);
      if (Math.abs(actualEnd - r.end) > 0.55 / fps) {
        try { overlay.clip.end = _fxTime(r.end); } catch (eTrim) {}
        actualEnd = _fxNum(overlay.clip.end.seconds, actualEnd);
      }
      if (Math.abs(actualEnd - r.end) > 0.55 / fps) {
        throw new Error("o overlay nao preservou a duracao do clipe");
      }
    }
    var resultados = [];
    for (i = 0; i < created.length; i++) {
      resultados.push({ track: created[i].track, start: created[i].start,
        end: created[i].end, videoOnly: true, blend: "Screen", opacity: opacity,
        doador: refs[i].donor.nome });
    }
    return "OK " + _fxJson({ ok: true, preset: preset, aplicados: created.length,
      applied: created.length, pulados: 0, skipped: 0, bin: FX_AUTO_BIN,
      parcial: false, videoOnly: true, origemOverlay: "outro_take",
      clonouTrackItem: false,
      avisos: ["camada Screen criada de outro take da pool ativa; nao e um clone do tratamento"],
      resultados: resultados });
  } catch (e) {
    if (e && e.fxResidualOverlay) { created.push(e.fxResidualOverlay); }
    var cleanupWarnings = [], restantes = [];
    if (e && e.fxCleanupWarnings) { cleanupWarnings = cleanupWarnings.concat(e.fxCleanupWarnings); }
    for (var j = created.length - 1; j >= 0; j--) {
      var cleanup = _fxRemoveOverlay(created[j]);
      cleanupWarnings = cleanupWarnings.concat(cleanup.avisos);
      if (!cleanup.timelineRemoved) { restantes.push(created[j]); }
    }
    /* O Premiere pode manter o ProjectItem marcado como "em uso" por alguns
       milissegundos depois de remover o TrackItem. Uma segunda varredura, so
       sobre artefatos com prefixo DECUPA.VIDEO e sem referencia global, fecha essa
       janela sem tocar em masters do editor. */
    try {
      _fxCleanAutoBin();
      try { $.sleep(60); } catch (eSweepWait) {}
      _fxCleanAutoBin();
    } catch (eSweep) {
      cleanupWarnings.push("nao consegui concluir a segunda varredura dos subclipes temporarios");
    }
    var artefatosRestantes = false;
    for (j = 0; j < created.length; j++) {
      try {
        if (created[j].projectItem && _fxProjectHasItem(created[j].projectItem)) {
          artefatosRestantes = true;
          break;
        }
      } catch (eStill) { artefatosRestantes = true; break; }
    }
    if (!artefatosRestantes && cleanupWarnings.length) {
      var avisosReais = [];
      for (j = 0; j < cleanupWarnings.length; j++) {
        if (String(cleanupWarnings[j]).indexOf("subclipe") < 0) {
          avisosReais.push(cleanupWarnings[j]);
        }
      }
      cleanupWarnings = avisosReais;
    }
    var motivo = "[" + etapa + "] " + (e && e.message ? e.message : e);
    if (restantes.length) {
      var restResults = [];
      for (j = 0; j < restantes.length; j++) {
        restResults.push({ track: restantes[j].track, start: restantes[j].start,
          end: restantes[j].end, videoOnly: true, estado: "residuo_na_timeline" });
      }
      cleanupWarnings.unshift("falha parcial: " + restantes.length + " overlay(s) ainda aparecem na timeline");
      return "OK " + _fxJson({ ok: false, parcial: true, aplicados: restantes.length,
        applied: restantes.length, pulados: Math.max(0, refs.length - restantes.length),
        skipped: Math.max(0, refs.length - restantes.length), motivo: motivo,
        incompletos: restantes.length, residuosTimeline: restantes.length,
        avisos: cleanupWarnings, resultados: restResults });
    }
    return "ERRO [" + etapa + "] " + (e && e.message ? e.message : e) +
      "; reverti os overlays deste lote" +
      (cleanupWarnings.length ? "; avisos de limpeza: " + cleanupWarnings.join("; ") : "");
  }
}

"efeitos.jsx carregado";
