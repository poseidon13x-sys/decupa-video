/* takes.jsx — helpers ExtendScript da aba TAKES (DECUPA.VIDEO v4, Fase D).
   Estilo ES3, mesmo padrao de editar.jsx: toda funcao devolve string
   "OK ..." ou "ERRO ...". Nada e apagado/cortado da timeline do usuario:
   abrir no Source e posicionar/selecionar/centralizar sao acoes de leitura.

   Chamadas vem SEMPRE do proprio painel (dados confiaveis). Varios pontos
   dependem de APIs do Premiere que nao dao pra testar sem o host (openSequence,
   sourceMonitor, importFiles) — marcados // SPIKE: com fallback + mensagem humana.

   A aba chama estes helpers pela ponte (VIBE.ponte.evalJsx). Requisito de
   integracao: a ponte precisa carregar este arquivo (`$.evalFile(.../takes.jsx)`)
   junto com editar.jsx pro `$.global.takes*` existir. */

var TICKS_POR_S = 254016000000;   // ticks por segundo no Premiere

function _seqAtiva() {
  try { return app.project.activeSequence; } catch (e) { return null; }
}

function _num(x, d) { var v = parseFloat(x); return isNaN(v) ? (d || 0) : v; }

function _json(o) {
  if (o === null || o === undefined) { return "null"; }
  if (typeof o === "number" || typeof o === "boolean") { return String(o); }
  if (typeof o === "string") {
    return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"';
  }
  if (o instanceof Array) {
    var a = [];
    for (var i = 0; i < o.length; i++) { a.push(_json(o[i])); }
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _json(o[k])); } }
  return "{" + p.join(",") + "}";
}

/* Caminho do .prproj aberto — o painel deriva a pasta de trabalho (_decupar). */
function takesProjetoPath() {
  try { return "OK " + (app.project.path || ""); }
  catch (e) { return "OK "; }
}

/* Normaliza caminho pra comparar (barras + minusculas). */
function _norm(p) {
  return String(p || "").replace(/\\/g, "/").toLowerCase();
}

/* Varre a arvore do projeto por um projectItem cuja midia == path. */
function _acharProjectItem(item, alvo) {
  try {
    if (item.getMediaPath && _norm(item.getMediaPath()) === alvo) { return item; }
  } catch (e) {}
  try {
    for (var i = 0; i < item.children.numItems; i++) {
      var r = _acharProjectItem(item.children[i], alvo);
      if (r) { return r; }
    }
  } catch (e2) {}
  return null;
}

/* Abre um take no Source Monitor — o playback oficial dos takes (o CEF do
   painel nao decodifica ProRes). Com in/out: marca no projectItem ANTES de
   abrir, entao o Source ja mostra o trecho exato do take. */
/* Miolo compartilhado: marca in/out no projectItem achado e o abre no Source.
   Reusado por takesAbrirNoSource (achou item) e por takesImportarEAbrirNoSource
   (importou item). Fallback pelo arquivo do disco quando openProjectItem falha. */
function _takesAbrirItemNoSource(item, inStr, outStr) {
  if (!item) { return "ERRO item vazio"; }
  var inS = parseFloat(inStr), outS = parseFloat(outStr);
  var temIO = !isNaN(inS) && !isNaN(outS) && outS > inS;
  if (temIO) {
    try { item.setInPoint(inS, 4); item.setOutPoint(outS, 4); }
    catch (eio) { try { item.setInPoint(inS); item.setOutPoint(outS); } catch (eio2) {} }
  }
  try {
    if (app.sourceMonitor && app.sourceMonitor.openProjectItem) {
      app.sourceMonitor.openProjectItem(item);
      return "OK aberto no Source" + (temIO ? " com in/out" : "");
    }
  } catch (e2) {}
  // fallback: abrir direto pelo arquivo (PPro 13+; sem as marcas do projectItem)
  try {
    var mp = "";
    try { mp = item.getMediaPath ? String(item.getMediaPath()) : ""; } catch (eMP) {}
    if (mp && app.sourceMonitor && app.sourceMonitor.openFilePath) {
      var ok = app.sourceMonitor.openFilePath(mp);
      if (ok !== false) { return "OK aberto no Source (arquivo)"; }
    }
  } catch (e) {}
  return "ERRO nao consegui abrir no Source (SPIKE)";
}

function takesAbrirNoSource(path, inStr, outStr) {
  if (!path) { return "ERRO caminho vazio"; }
  var resolvido = midiaResolver(path);
  var pit = resolvido && resolvido.item;
  if (pit) { return _takesAbrirItemNoSource(pit, inStr, outStr); }
  // Midia offline: o arquivo nao esta mais onde o acervo gravou (HD trocou de
  // letra / pasta mudou). O painel traduz "ERRO offline:" pra mensagem leiga
  // com o ultimo local conhecido + fluxo de relink (caso real 30/07).
  if (!resolvido || !resolvido.existe) {
    return "ERRO offline: " + ((resolvido && resolvido.final) || path);
  }
  // sem projectItem no projeto (acervo lazy): abre direto do disco, sem marcas
  try {
    if (app.sourceMonitor && app.sourceMonitor.openFilePath) {
      var ok = app.sourceMonitor.openFilePath(String(resolvido.final));
      if (ok !== false) { return "OK aberto no Source (arquivo)"; }
    }
  } catch (e) {}
  return "ERRO nao consegui abrir no Source (SPIKE): " + path;
}

/* Anexo idempotente: o item pode ter acabado de ser importado OU ja existir no
   projeto sem proxy. O bug antigo deixava o attach dentro de `if (!item)` e,
   nesse segundo caso, ignorava para sempre o proxy conhecido do acervo. */
function _takesAnexarProxy(item, proxyPath) {
  if (!item || !proxyPath) { return false; }
  try { if (!(new File(String(proxyPath))).exists) { return false; } }
  catch (ePx) { return false; }
  try { if (item.hasProxy && item.hasProxy()) { return true; } } catch (eTem) {}
  try { if (item.canProxy && !item.canProxy()) { return false; } } catch (ePode) {}
  try {
    // MEDIDO AO VIVO (03/09, Premiere 2026 Win): attachProxy com caminho de
    // barra normal "F:/x/y_Proxy.mov" NAO lanca erro e NAO anexa (hasProxy segue
    // 0). Com o caminho nativo (File.fsName, barra invertida no Windows) anexa
    // (hasProxy=1). O painel manda tudo com "/" (lei da casa) — entao a
    // conversao para nativo e AQUI, na fronteira com o host. O aplicar_proxy.jsx
    // ja fazia isso; este helper nao, e por isso 143 takes importados pela aba
    // Takes estavam no projeto sem proxy.
    var arqProxy = new File(String(proxyPath));
    var nativo = String(arqProxy.fsName || proxyPath);
    item.attachProxy(nativo, 0);
    try { return item.hasProxy ? !!item.hasProxy() : true; } catch (eConf) { return true; }
  } catch (eP) { return false; }
}

/* Importa SO este arquivo (se ainda nao estiver no projeto) no bin
   DECUPAGEM/<acervo> e abre no Source com in/out do take (lazy, 24/jul).
   O anexo do proxy migrou do importão para este import por-take. */
function takesImportarEAbrirNoSource(path, inSeg, outSeg, nomeBin, proxyPath) {
  if (!path) { return "ERRO caminho vazio"; }
  try {
    var rotulo = String(nomeBin || "acervo").replace(/[\\\/]/g, "-");
    var resolvido = midiaAcharOuImportar(path, "DECUPAGEM/" + rotulo);
    var item = resolvido && resolvido.item;
    if (!item) {
      var finalMidia = (resolvido && resolvido.final) || path;
      if (resolvido && resolvido.existe) {
        return "ERRO o arquivo existe, mas o Premiere não conseguiu importar a mídia · caminho conferido: " +
          finalMidia + " · importe no painel Projeto ou use Localizar arquivo";
      }
      return "ERRO offline: " + finalMidia;
    }
    // Sempre tenta o vinculo, inclusive quando o original ja estava no projeto.
    // Proxy sumido/falho nao derruba a abertura do take: o original continua valido
    // — mas o painel PRECISA saber (antes o resultado era jogado fora e o editor
    // descobria o take sem proxy so na timeline pesada).
    var proxyStatus = "";
    if (proxyPath) {
      try {
        if ((new File(String(proxyPath))).exists) {
          proxyStatus = _takesAnexarProxy(item, proxyPath) ? "proxy=ok" : "proxy=falhou";
        } else { proxyStatus = "proxy=sumido"; }
      } catch (eProxyArquivo) { proxyStatus = "proxy=falhou"; }
    }
    var aberto = _takesAbrirItemNoSource(item, inSeg, outSeg);
    return proxyStatus && aberto.indexOf("OK") === 0 ? aberto + " · " + proxyStatus : aberto;
  } catch (e) { return "ERRO " + e; }
}

/* Resolve a sequencia preferindo nome exato. Entre parciais, usa o nome mais
   longo e, no empate, a sequencia de indice mais alto (a mais recente). */
function _resolverSequencia(nomeSeq) {
  var alvo = String(nomeSeq || "").toLowerCase();
  if (alvo) {
    try {
      var seqs = app.project.sequences;
      var exatas = [], parciais = [];
      for (var i = 0; i < seqs.numSequences; i++) {
        var s = seqs[i];
        var nome = "", nm = "";
        try { nome = String(s.name || ""); nm = nome.toLowerCase(); } catch (eN) {}
        if (!nm || nm.indexOf(alvo) < 0) { continue; }
        var item = { seq: s, nome: nome, indice: i };
        if (nm === alvo) { exatas.push(item); } else { parciais.push(item); }
      }
      var candidatos = exatas.length ? exatas : parciais;
      if (candidatos.length) {
        var melhor = candidatos[0];
        for (var j = 1; j < candidatos.length; j++) {
          var atual = candidatos[j];
          if (atual.nome.length > melhor.nome.length ||
              atual.nome.length === melhor.nome.length && atual.indice > melhor.indice) {
            melhor = atual;
          }
        }
        var aviso = "";
        if (candidatos.length > 1) {
          aviso = "Encontrei " + candidatos.length + " sequências " +
            (exatas.length ? "com esse nome" : "parecidas") + " e abri ‘" + melhor.nome + "’.";
        }
        return { seq: melhor.seq, aviso: aviso };
      }
    } catch (e) {}
  }
  var ativa = _seqAtiva();
  return { seq: ativa, aviso: alvo && ativa ? "Não achei a sequência pedida; usei a sequência ativa ‘" + ativa.name + "’." : "" };
}

/* API nativa do Premiere: abre a sequencia pelo ID e confirma a ativa. */
function _abrirSequencia(seq) {
  if (!seq) { return false; }
  try { app.project.openSequence(seq.sequenceID); } catch (eO) {}
  try { app.project.activeSequence = seq; } catch (eA) {}
  try { return app.project.activeSequence === seq; } catch (eC) { return true; }
}

function _ativarSequencia(nomeSeq) {
  var escolha = _resolverSequencia(nomeSeq);
  if (escolha.seq) { _abrirSequencia(escolha.seq); }
  return escolha;
}

/* Posiciona o playhead da sequencia (segundos) — helper simples pedido no contrato. */
function takesIrParaTake(nomeSeq, segStr) {
  var escolha = _ativarSequencia(nomeSeq), seq = escolha.seq;
  if (!seq) { return "ERRO sem sequencia (nem ativa, nem '" + nomeSeq + "')"; }
  var seg = _num(segStr);
  try {
    // SPIKE: setPlayerPosition aceita ticks em STRING.
    seq.setPlayerPosition(String(Math.round(seg * TICKS_POR_S)));
    if (escolha.aviso) { return "OK_AVISO|" + escolha.aviso; }
    return "OK playhead em " + seg.toFixed(2) + "s na sequencia '" + seq.name + "'";
  } catch (e) { return "ERRO setPlayerPosition (SPIKE): " + e; }
}

/* Desmarca todos os clipes de video da sequencia. */
function _limparSelecaoVideo(seq) {
  try {
    var selecionados = seq.getSelection();
    if (selecionados && selecionados.length) {
      for (var i = 0; i < selecionados.length; i++) {
        try { selecionados[i].setSelected(false, false); } catch (eS) {}
      }
      return;
    }
  } catch (eSel) {}
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      try { tr.clips[c].setSelected(false, false); } catch (e) {}
    }
  }
}

/* "Ver na timeline": procura sem alterar a timeline; so abre/move quando ha
   identidade de midia e intervalo-fonte comprovados. */
function _takesAddSeq(lista, seq) {
  if (!seq) { return; }
  for (var i = 0; i < lista.length; i++) { if (lista[i] === seq) { return; } }
  lista.push(seq);
}

/* A sequencia ativa e a porta esperada vem primeiro; copias/editadas restantes
   entram depois. Nenhuma e aberta antes de existir um match comprovado. */
function _takesSequenciasBusca(nomeSeq) {
  var lista = [], escolha = _resolverSequencia(nomeSeq);
  _takesAddSeq(lista, _seqAtiva());
  _takesAddSeq(lista, escolha.seq);
  try {
    var seqs = app.project.sequences;
    for (var i = 0; i < seqs.numSequences; i++) { _takesAddSeq(lista, seqs[i]); }
  } catch (e) {}
  return { lista: lista, aviso: "" };
}

function _takesAddPath(paths, path) {
  var p = _norm(path);
  if (p) { paths["p|" + p] = true; }
}

function _takesAddItem(identidade, item) {
  if (!item) { return; }
  var id = "";
  try { id = String(item.nodeId || ""); } catch (eI) {}
  if (id) { identidade.ids["n|" + id] = true; }
  try { _takesAddPath(identidade.paths, item.getMediaPath()); } catch (eM) {}
  try {
    if (item.hasProxy && item.hasProxy()) { _takesAddPath(identidade.paths, item.getProxyPath()); }
  } catch (eP) {}
}

/* Identidade canonica: o original continua sendo a origem do recibo; o proxy e
   apenas outro caminho aceito para chegar ao mesmo ProjectItem do Premiere. */
function _takesIdentidade(originalPath, proxyPath) {
  var identidade = { original: String(originalPath || ""), ids: {}, paths: {} };
  var caminhos = [originalPath, proxyPath];
  for (var p = 0; p < caminhos.length; p++) {
    if (!caminhos[p]) { continue; }
    _takesAddPath(identidade.paths, caminhos[p]);
    try {
      var matches = app.project.rootItem.findItemsMatchingMediaPath(String(caminhos[p]), 1);
      if (matches) {
        for (var m = 0; m < matches.length; m++) { _takesAddItem(identidade, matches[m]); }
      }
    } catch (eFind) {}
  }
  return identidade;
}

function _takesMesmoItem(item, identidade) {
  if (!item) { return false; }
  var id = "";
  try { id = String(item.nodeId || ""); } catch (eI) {}
  if (id && identidade.ids["n|" + id]) { return true; }
  var media = "", proxy = "";
  try { media = _norm(item.getMediaPath()); } catch (eM) {}
  try {
    if (item.hasProxy && item.hasProxy()) { proxy = _norm(item.getProxyPath()); }
  } catch (eP) {}
  return !!((media && identidade.paths["p|" + media]) ||
    (proxy && identidade.paths["p|" + proxy]));
}

/* O take pode ter sido aparado na copia editada. Em vez de afrouxar 0,35 s sem
   limite, exige sobreposicao entre o intervalo-fonte do take e o do clipe. */
function _takesAcharNaSequencia(seq, identidade, inS, outS) {
  var melhor = null;
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      if (!_takesMesmoItem(cl.projectItem, identidade)) { continue; }
      var clIn = NaN, clOut = NaN;
      try { clIn = Number(cl.inPoint.seconds); } catch (eIn) {}
      try { clOut = Number(cl.outPoint.seconds); } catch (eOut) {}
      if (isNaN(clIn)) { continue; }
      var delta = Math.abs(clIn - inS), sobre = 0, temporal = delta <= 0.35;
      if (outS > inS && !isNaN(clOut) && clOut > clIn) {
        sobre = Math.min(outS, clOut) - Math.max(inS, clIn);
        temporal = sobre > 0 || delta <= 0.35;
      }
      if (!temporal) { continue; }
      if (!melhor || delta < melhor.delta) {
        melhor = { clipe: cl, delta: delta, sobreposicao: sobre };
      }
    }
  }
  return melhor;
}

/* Comprova identidade original/proxy + intervalo-fonte antes de revelar. */
function takesVerNaTimeline(nomeSeq, originalPath, inStr, proxyPath, outStr) {
  var busca = _takesSequenciasBusca(nomeSeq);
  if (!busca.lista.length) { return "ERRO sem sequencia aberta"; }
  var inS = _num(inStr), outS = _num(outStr), identidade = _takesIdentidade(originalPath, proxyPath);
  var achado = null, seq = null;
  for (var s = 0; s < busca.lista.length; s++) {
    achado = _takesAcharNaSequencia(busca.lista[s], identidade, inS, outS);
    if (achado) { seq = busca.lista[s]; break; }
  }
  if (!achado || !seq) {
    return "OK_NAO_ACHADO|" + _json({ status: "nao_achado", origemOriginal: identidade.original,
      sequenciasConsultadas: busca.lista.length, aviso: busca.aviso });
  }
  _abrirSequencia(seq);
  _limparSelecaoVideo(seq);
  try { achado.clipe.setSelected(true, true); } catch (eS) {}
  var st = 0, trackItemId = "", mediaNodeId = "", seqId = "";
  try { st = achado.clipe.start.seconds; } catch (eSt) {}
  try { trackItemId = String(achado.clipe.nodeId || ""); } catch (eT) {}
  try { mediaNodeId = String(achado.clipe.projectItem.nodeId || ""); } catch (eM) {}
  try { seqId = String(seq.sequenceID || ""); } catch (eQ) {}
  try { seq.setPlayerPosition(String(Math.round(st * TICKS_POR_S))); } catch (eP) {}
  return "OK_ACHADO|" + _json({ status: "achado", origemOriginal: identidade.original,
    sequenciaId: seqId, sequenciaNome: String(seq.name || ""), trackItemId: trackItemId,
    mediaNodeId: mediaNodeId, inicio: st, deltaIn: achado.delta,
    sobreposicao: achado.sobreposicao, aviso: busca.aviso });
}

/* Importa o XML reorganizado (Reorganizar timeline). Best-effort. */
function takesImportarXml(path) {
  if (!path) { return "ERRO caminho do XML vazio"; }
  try {
    var root = app.project.rootItem, dec = null, alvo = null, i;
    for (i = 0; i < root.children.numItems; i++) {
      if (String(root.children[i].name) === "DECUPAGEM") { dec = root.children[i]; break; }
    }
    if (!dec) { try { dec = root.createBin("DECUPAGEM"); } catch (eB) { dec = null; } }
    if (!dec) { return "ERRO nao consegui criar o bin DECUPAGEM"; }
    for (i = 0; i < dec.children.numItems; i++) {
      if (String(dec.children[i].name) === "REORGANIZADAS") { alvo = dec.children[i]; break; }
    }
    if (!alvo) { try { alvo = dec.createBin("REORGANIZADAS"); } catch (eS) { alvo = dec; } }
    // SPIKE: importFiles(paths, suppressUI, targetBin, importAsNumberedStills)
    app.project.importFiles([String(path)], true, alvo, false);
    return "OK XML importado";
  } catch (e) { return "ERRO importFiles (SPIKE): " + e; }
}

$.global.takesProjetoPath = takesProjetoPath;
$.global.takesAbrirNoSource = takesAbrirNoSource;
$.global.takesImportarEAbrirNoSource = takesImportarEAbrirNoSource;
$.global.takesIrParaTake = takesIrParaTake;
$.global.takesVerNaTimeline = takesVerNaTimeline;
$.global.takesImportarXml = takesImportarXml;
