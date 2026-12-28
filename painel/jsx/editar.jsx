/* editar.jsx — suite Editar do DECUPA.VIDEO (ExtendScript ES3).
   Todas as funções devolvem string: "OK ..." ou "ERRO ..."; JSON via _json().
   Nada é apagado/cortado da timeline do usuário sem querer — snap só MOVE,
   burst/autofill só INSEREM em track ACIMA, ducking/nivelar só somam keyframes,
   e o Cut&Clean DESABILITA (recuperável), nunca deleta.

   Vários trechos dependem de APIs do Premiere que não dá pra testar sem o host
   (QE, keyframes de Volume/Level). Estão marcados com // SPIKE: e têm
   fallback + mensagem humana. */

var TICKS_POR_S = 254016000000;   // ticks por segundo no Premiere
var _editarUltimaMidia = null;

function _seqAtiva() {
  var seq = app.project.activeSequence;
  if (!seq) { return null; }
  return seq;
}

function _editarSeqPorId(sequenceID) {
  var esperado = String(sequenceID || "");
  if (!esperado) { return null; }
  try {
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      var seq = app.project.sequences[i];
      try { if (String(seq.sequenceID || "") === esperado) { return seq; } } catch (eI) {}
    }
  } catch (e) {}
  return null;
}

/* ST (26/08): sequência de decupagem (DECUPADO_*) é acervo, nunca bancada. Toda
   função que ESCREVE na régua/trilhas passa por aqui. «DECUPADO_OURO_05 [IDEIA A]»
   é cópia de trabalho, não decupagem. Espelho de _csEhDecupagem (criar_sequencia.jsx). */
function _edEhDecupagem(nomeStr) {
  var n = String(nomeStr || "");
  if (/\[IDEIA\s+[A-Z]+\]\s*$/i.test(n)) { return false; }
  if (/^DECUPADO[_\s]/i.test(n)) { return true; }
  if (/▸\s*DECUPADO\s/i.test(n)) { return true; }
  return false;
}
function _edRecusaDecupagem(seq) {
  var nome = ""; try { nome = String(seq.name || ""); } catch (eN) { nome = ""; }
  if (!_edEhDecupagem(nome)) { return ""; }
  return "ERRO esta é uma sequência de decupagem («" + nome +
    "») — o DECUPA.VIDEO trabalha numa cópia de trabalho, nunca nela; nada foi alterado";
}

function _json(o) {
  // serializador mínimo ES3 (ExtendScript não garante JSON nativo)
  if (o === null || o === undefined) { return "null"; }
  // NaN/Infinity viram "NaN"/"Infinity" no String() — texto que NÃO é JSON. Um
  // número podre em UM campo derruba o JSON.parse do painel INTEIRO, a resposta
  // boa some e o rodapé acusa "não consegui ler a sequência" com a timeline
  // aberta na tela. Número não-finito vira null (o painel já lê com Number()).
  if (typeof o === "number") { return isFinite(o) ? String(o) : "null"; }
  if (typeof o === "boolean") { return String(o); }
  if (typeof o === "string") {
    return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      .replace(/[\n\r\t]/g, " ") + '"';
  }
  if (o instanceof Array || Object.prototype.toString.call(o) === "[object Array]") {
    var a = [];
    for (var i = 0; i < o.length; i++) { a.push(_json(o[i])); }
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _json(o[k])); } }
  return "{" + p.join(",") + "}";
}

function _parse(s) {
  // os JSON que entram vêm SEMPRE do nosso próprio painel (dados confiáveis).
  try { return eval("(" + s + ")"); } catch (e) { return null; }
}

function _num(x, d) { var v = parseFloat(x); return isNaN(v) ? (d || 0) : v; }
function _edCaminho(path) { return String(path || "").replace(/\\/g, "/"); }

function _edRespostaTrilha(seq, cl, track) {
  var path = "", mediaNodeId = "", trackItemId = "";
  try { path = _edCaminho(cl.projectItem.getMediaPath() || ""); } catch (eP) { path = ""; }
  try { mediaNodeId = String(cl.projectItem.nodeId || ""); } catch (eM) { mediaNodeId = ""; }
  try { trackItemId = String(cl.nodeId || ""); } catch (eT) { trackItemId = ""; }
  return {
    path: path,
    sequenceId: String(seq.sequenceID || ""),
    trackItemId: trackItemId,
    mediaNodeId: mediaNodeId,
    nodeId: mediaNodeId,
    track: track,
    startSeq: cl.start.seconds,
    endSeq: cl.end.seconds,
    sourceIn: cl.inPoint.seconds,
    sourceOut: cl.outPoint.seconds,
    inPoint: cl.inPoint.seconds,
    dur: cl.end.seconds - cl.start.seconds
  };
}

/* Caminho do .prproj aberto — o painel deriva a pasta de trabalho (memória). */
function editarProjetoPath() {
  try { return "OK " + (app.project.path || ""); }
  catch (e) { return "OK "; }
}

/* Identidade do projeto: caminho + documentID (GUID nativo do .prproj, imune a
   rename/mover se o host cumprir). documentID é SPIKE — pode não existir na versão;
   por isso vem em try/catch e o painel tem fallback (GUID próprio). */
function editarProjetoId() {
  var p = "", id = "";
  try { p = app.project.path || ""; } catch (eP) { p = ""; }
  try { id = app.project.documentID || ""; } catch (eI) { id = ""; }
  function _escId(s) { return String(s).replace(/\\/g, "/").replace(/"/g, '\\"'); }
  return "OK " + '{"path":"' + _escId(p) + '","documentID":"' + _escId(id) + '"}';
}

/* Trilha de áudio selecionada -> caminho + posição na sequência + nodeId/track.
   (nodeId/track servem pra vigia de re-âncora e pro ducking encontrar o clipe.) */
function editarTrilhaSelecionada() {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var sel = false;
      try { sel = cl.isSelected(); } catch (e) { sel = false; }
      if (!sel) { continue; }
      var path = "";
      try { path = cl.projectItem.getMediaPath(); } catch (e2) { path = ""; }
      if (!path) { return "ERRO clipe de áudio sem mídia"; }
      return "OK " + _json(_edRespostaTrilha(seq, cl, t));
    }
  }
  return "ERRO nenhum clipe de áudio selecionado na timeline";
}

/* Áudios que o editor já trouxe pro projeto, pra ele escolher a música da grade
   numa lista. Os sons de transição do próprio painel ficam de fora. */
function editarMusicasDoProjeto() {
  var achados = [], vistos = {};
  function varrer(item, nivel) {
    if (!item || nivel > 8 || achados.length >= 40) { return; }
    var n = 0;
    try { n = item.children ? item.children.numItems : 0; } catch (e0) { n = 0; }
    for (var i = 0; i < n && achados.length < 40; i++) {
      var filho = item.children[i], path = "";
      try { path = String(filho.getMediaPath() || ""); } catch (e1) { path = ""; }
      if (path) {
        var chave = path.replace(/\\/g, "/").toLowerCase();
        if (/\.(wav|mp3|m4a|aac|aif|aiff|flac|ogg)$/.test(chave) && !vistos[chave] &&
            chave.indexOf("/transicoes/lib/") < 0) {
          vistos[chave] = 1;
          achados.push({ nome: String(filho.name || ""), path: path });
        }
      } else { varrer(filho, nivel + 1); }
    }
  }
  try { varrer(app.project.rootItem, 0); } catch (e) { return "ERRO " + e; }
  return "OK " + _json({ musicas: achados });
}

/* ---- achar/importar mídia por caminho (mesmo padrão do livre.jsx) ---- */
/* Item do projeto pelo NOME (busca em profundidade). Rede de segurança pro
   clipe de áudio que chega sem projectItem — nome de clipe é, na prática, o nome
   do arquivo. Quem usa isso marca a resposta como aproximação. */
function _edItemPorNome(item, nome) {
  var alvo = String(nome || "").toLowerCase();
  if (!alvo) { return null; }
  try {
    if (item.name && String(item.name).toLowerCase() === alvo &&
        item.getMediaPath && String(item.getMediaPath() || "")) {
      return item;
    }
  } catch (e) {}
  try {
    for (var i = 0; i < item.children.numItems; i++) {
      var r = _edItemPorNome(item.children[i], nome);
      if (r) { return r; }
    }
  } catch (e2) {}
  return null;
}

function _edAcharOuImportar(path) {
  var r = midiaAcharOuImportar(path, "DECUPA.VIDEO \u25B8 MÚSICAS");
  _editarUltimaMidia = r;
  return r && r.item ? r.item : null;
}

/* Coloca a MÚSICA do briefing na sequência ativa (a trilha que o Montar preserva).
   Idempotente: se um clipe com o MESMO arquivo já está em qualquer trilha de
   áudio, devolve esse clipe em vez de inserir outro. Senão importa (se preciso)
   e insere na primeira trilha de áudio livre no intervalo, a partir de startS.
   Retorno no MESMO formato do editarTrilhaSelecionada. */
function editarInserirMusica(pathStr, startStr, substituirJson, atalhoDesfazerStr, sequenceId) {
  // sequenceId (ST, 26/08): o painel manda a sequência de trabalho por id — a
  // activeSequence pode ainda ser a de antes no tick da troca.
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var path = String(pathStr || "");
  if (!path) { return "ERRO sem caminho de música"; }
  var startS = parseFloat(startStr); if (isNaN(startS) || startS < 0) { startS = 0; }
  var substituir = substituirJson ? _parse(substituirJson) : null;
  var atalhoDesfazer = String(atalhoDesfazerStr || "Ctrl+Z");
  function _resp(cl, t) {
    return "OK " + _json(_edRespostaTrilha(seq, cl, t));
  }
  // Sem alvo explícito, mantém a idempotência antiga. Numa TROCA, a faixa e o
  // ponto da música anterior são o contrato; achar Destiny em outro lugar não
  // autoriza abandonar Closer na timeline.
  if (!substituir) {
    for (var t0 = 0; t0 < seq.audioTracks.numTracks; t0++) {
      var tr0 = seq.audioTracks[t0];
      for (var c0 = 0; c0 < tr0.clips.numItems; c0++) {
        var p0 = "";
        try { p0 = tr0.clips[c0].projectItem.getMediaPath() || ""; } catch (eP0) { p0 = ""; }
        if (_edCaminho(p0).toLowerCase() === _edCaminho(path).toLowerCase()) {
          return _resp(tr0.clips[c0], t0);
        }
      }
    }
  }
  var pit = _edAcharOuImportar(path);
  if (!pit) {
    var finalMidia = _editarUltimaMidia && _editarUltimaMidia.final ?
      _editarUltimaMidia.final : _edCaminho(path);
    if (_editarUltimaMidia && _editarUltimaMidia.existe) {
      return "ERRO o arquivo existe, mas o Premiere não conseguiu importar a música · caminho conferido: " +
        finalMidia + " · importe no painel Projeto ou use Localizar arquivo";
    }
    return "ERRO música não encontrada · caminho conferido: " + finalMidia +
      " · use Localizar arquivo";
  }
  var durMedia = 0;
  try {
    var om = pit.getOutPoint ? pit.getOutPoint() : null;
    durMedia = om && om.seconds !== undefined ? om.seconds : parseFloat(om) || 0;
  } catch (eD) { durMedia = 0; }
  // música inteira: limpa in/out herdados de outra operação (fail-soft por versão)
  try { pit.clearInPoint(2); } catch (eCi) { try { pit.clearInPoint(); } catch (eCi2) {} }
  try { pit.clearOutPoint(2); } catch (eCo) { try { pit.clearOutPoint(); } catch (eCo2) {} }
  // Troca explícita: preflight da nova mídia já passou. Só agora removemos a
  // antiga, na mesma faixa e sem ripple, e plantamos a nova no mesmo início.
  if (substituir) {
    var antigo = null, faixaAntiga = -1, caminhoAntigo = _edCaminho(
      substituir.sourcePath || substituir.path || "").toLowerCase();
    var idAntigo = String(substituir.trackItemId || "");
    for (var ta = 0; ta < seq.audioTracks.numTracks && !antigo; ta++) {
      var clipsA = seq.audioTracks[ta].clips;
      for (var ca = 0; ca < clipsA.numItems; ca++) {
        var clA = clipsA[ca], idA = "", pathA = "";
        try { idA = String(clA.nodeId || ""); } catch (eIdA) {}
        try { pathA = _edCaminho(clA.projectItem.getMediaPath() || "").toLowerCase(); } catch (ePathA) {}
        if ((idAntigo && idA === idAntigo) || (!idAntigo && caminhoAntigo && pathA === caminhoAntigo)) {
          antigo = clA; faixaAntiga = ta; break;
        }
      }
    }
    if (!antigo) {
      return "ERRO não achei a música que seria substituída; nada foi alterado";
    }
    var inicioAntigo = 0, itemAntigo = null;
    try { inicioAntigo = Number(antigo.start.seconds) || 0; } catch (eIniA) {}
    try { itemAntigo = antigo.projectItem; } catch (eItemA) {}
    var faixa = seq.audioTracks[faixaAntiga], removeu = false;
    try { antigo.remove(false, false); removeu = true; }
    catch (eRem) { return "ERRO não consegui retirar a música anterior; nada foi alterado"; }
    try { faixa.overwriteClip(pit, inicioAntigo); }
    catch (eTroca) {
      try { var tempoTroca = new Time(); tempoTroca.seconds = inicioAntigo; faixa.overwriteClip(pit, tempoTroca); }
      catch (eTroca2) {
        var restaurou = false;
        if (removeu && itemAntigo) {
          try { faixa.overwriteClip(itemAntigo, inicioAntigo); restaurou = true; } catch (eVolta) {}
        }
        return restaurou ?
          "ERRO não consegui colocar a música nova; restaurei a anterior" :
          "ERRO não consegui colocar a música nova nem restaurar a anterior; use " +
            atalhoDesfazer + " antes de continuar";
      }
    }
    var confirmado = null, menorTroca = 0.05;
    for (var ct = 0; ct < faixa.clips.numItems; ct++) {
      var clipT = faixa.clips[ct], pathT = "", deltaT = 999;
      try { pathT = _edCaminho(clipT.projectItem.getMediaPath() || "").toLowerCase(); } catch (ePT) {}
      try { deltaT = Math.abs(clipT.start.seconds - inicioAntigo); } catch (eDT) {}
      if (pathT === _edCaminho(path).toLowerCase() && deltaT <= menorTroca) {
        menorTroca = deltaT; confirmado = clipT;
      }
    }
    if (!confirmado) {
      return "ERRO o Premiere não confirmou a troca; use " + atalhoDesfazer + " antes de continuar";
    }
    return _resp(confirmado, faixaAntiga);
  }
  // primeira trilha de áudio destravada e LIVRE no intervalo da música
  var alvoT = -1;
  for (var t1 = 0; t1 < seq.audioTracks.numTracks; t1++) {
    var tr1 = seq.audioTracks[t1];
    var travada = false;
    try { travada = tr1.isLocked(); } catch (eL) { travada = false; }
    if (travada) { continue; }
    var livre = true;
    for (var c1 = 0; c1 < tr1.clips.numItems; c1++) {
      var cl1 = tr1.clips[c1];
      var fimNovo = durMedia > 0 ? startS + durMedia : Number.MAX_VALUE;
      if (cl1.end.seconds > startS && cl1.start.seconds < fimNovo) { livre = false; break; }
    }
    if (livre) { alvoT = t1; break; }
  }
  if (alvoT < 0) { return "ERRO nenhuma trilha de áudio livre pra receber a música"; }
  var tr = seq.audioTracks[alvoT];
  try { tr.overwriteClip(pit, startS); }
  catch (eO) {
    try { var tt = new Time(); tt.seconds = startS; tr.overwriteClip(pit, tt); }
    catch (eO2) { return "ERRO não consegui inserir a música: " + eO2; }
  }
  // reencontra o clipe plantado pra devolver a posição real
  var melhor = null, dmin = 0.05;
  for (var c2 = 0; c2 < tr.clips.numItems; c2++) {
    var d = Math.abs(tr.clips[c2].start.seconds - startS);
    if (d <= dmin) { dmin = d; melhor = tr.clips[c2]; }
  }
  if (!melhor) { return "ERRO inseri mas não reencontrei o clipe da música"; }
  return _resp(melhor, alvoT);
}

/* Insere um WAV/MP3 de NARRAÇÃO no cursor da sequência ativa.
   Idempotente por caminho: o mesmo arquivo já plantado volta como resposta e
   não é importado nem duplicado. Usa a primeira faixa destravada cujo intervalo
   [CTI, CTI+duração] esteja livre. ExtendScript ES3 estrito. */
function editarInserirNarracao(pathStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var caminho = _edCaminho(pathStr);
  if (!caminho) { return "ERRO sem caminho de narração"; }
  var alvo = caminho.toLowerCase();
  var t, c, tr, cl, atual;

  for (t = 0; t < seq.audioTracks.numTracks; t++) {
    tr = seq.audioTracks[t];
    for (c = 0; c < tr.clips.numItems; c++) {
      cl = tr.clips[c];
      atual = "";
      try { atual = _edCaminho(cl.projectItem.getMediaPath() || "").toLowerCase(); }
      catch (ePath) { atual = ""; }
      if (atual === alvo) {
        return "OK " + _json({ track: t, inicio: Number(cl.start.seconds) || 0 });
      }
    }
  }

  var resolvida = midiaAcharOuImportar(caminho, "DECUPA.VIDEO \u25B8 NARRAÇÃO");
  var pit = resolvida && resolvida.item ? resolvida.item : null;
  if (!pit) {
    var conferido = resolvida && resolvida.final ? resolvida.final : caminho;
    if (resolvida && resolvida.existe) {
      return "ERRO o arquivo existe, mas o Premiere não conseguiu importar a narração · caminho conferido: " +
        conferido;
    }
    return "ERRO narração não encontrada · caminho conferido: " + conferido;
  }

  var inicio = 0;
  try { inicio = Number(seq.getPlayerPosition().seconds) || 0; } catch (eCTI) { inicio = 0; }
  if (inicio < 0) { inicio = 0; }
  var duracao = 0;
  try {
    var pontoSaida = pit.getOutPoint ? pit.getOutPoint() : null;
    duracao = pontoSaida && pontoSaida.seconds !== undefined ?
      Number(pontoSaida.seconds) : Number(pontoSaida) || 0;
  } catch (eDur) { duracao = 0; }
  try { pit.clearInPoint(2); } catch (eIn) { try { pit.clearInPoint(); } catch (eIn2) {} }
  try { pit.clearOutPoint(2); } catch (eOut) { try { pit.clearOutPoint(); } catch (eOut2) {} }

  var faixaAlvo = -1;
  var fimNovo = duracao > 0 ? inicio + duracao : Number.MAX_VALUE;
  for (t = 0; t < seq.audioTracks.numTracks; t++) {
    tr = seq.audioTracks[t];
    var travada = false;
    try { travada = tr.isLocked(); } catch (eLock) { travada = false; }
    if (travada) { continue; }
    var livre = true;
    for (c = 0; c < tr.clips.numItems; c++) {
      cl = tr.clips[c];
      if (cl.end.seconds > inicio && cl.start.seconds < fimNovo) {
        livre = false;
        break;
      }
    }
    if (livre) { faixaAlvo = t; break; }
  }
  if (faixaAlvo < 0) {
    return "ERRO nenhuma trilha de áudio livre pra receber a narração";
  }

  tr = seq.audioTracks[faixaAlvo];
  try { tr.overwriteClip(pit, inicio); }
  catch (eInserir) {
    try {
      var tempo = new Time();
      tempo.seconds = inicio;
      tr.overwriteClip(pit, tempo);
    } catch (eInserir2) {
      return "ERRO não consegui inserir a narração: " + eInserir2;
    }
  }

  var melhor = null;
  var menorDelta = 0.05;
  for (c = 0; c < tr.clips.numItems; c++) {
    cl = tr.clips[c];
    atual = "";
    var delta = 999;
    try { atual = _edCaminho(cl.projectItem.getMediaPath() || "").toLowerCase(); }
    catch (ePath2) { atual = ""; }
    try { delta = Math.abs(Number(cl.start.seconds) - inicio); } catch (eDelta) { delta = 999; }
    if (atual === alvo && delta <= menorDelta) {
      menorDelta = delta;
      melhor = cl;
    }
  }
  if (!melhor) {
    return "ERRO o Premiere tentou inserir, mas não confirmou o clipe da narração";
  }
  return "OK " + _json({
    track: faixaAlvo,
    inicio: Number(melhor.start.seconds) || inicio
  });
}

/* Ajusta somente os pontos de fonte e a duração do TrackItem já adotado.
   O arquivo de mídia permanece intocado. A resposta é sempre uma releitura do
   clipe no host, nunca uma projeção otimista dos valores pedidos pelo painel. */
function editarAplicarJanelaTrilha(sequenceId, trackItemId, mediaNodeId, sourcePath,
                                   trackStr, startStr, sourceInStr, sourceOutStr) {
  var seq = _editarSeqPorId(sequenceId);
  if (!seq) { return "ERRO não achei a sequência da música"; }
  var track = parseInt(trackStr, 10), start = _num(startStr), sourceIn = _num(sourceInStr);
  var sourceOut = _num(sourceOutStr), path = _edCaminho(sourcePath).toLowerCase();
  if (!(sourceOut > sourceIn) || sourceIn < 0) { return "ERRO recorte de música inválido"; }
  if (isNaN(track) || track < 0 || track >= seq.audioTracks.numTracks) {
    return "ERRO trilha da música não existe mais";
  }
  var tr = seq.audioTracks[track], travada = false, achado = null;
  try { travada = tr.isLocked(); } catch (eL) { travada = false; }
  if (travada) { return "ERRO a trilha da música está travada"; }
  for (var i = 0; i < tr.clips.numItems; i++) {
    var cl = tr.clips[i], idItem = "", idMidia = "", clPath = "";
    try { idItem = String(cl.nodeId || ""); } catch (eI) {}
    try { idMidia = String(cl.projectItem.nodeId || ""); } catch (eM) {}
    try { clPath = _edCaminho(cl.projectItem.getMediaPath() || "").toLowerCase(); } catch (eP) {}
    if (trackItemId && idItem === String(trackItemId)) { achado = cl; break; }
    if (!achado && idMidia === String(mediaNodeId || "") && clPath === path &&
        Math.abs(cl.start.seconds - start) < 0.051) { achado = cl; }
  }
  if (!achado) { return "ERRO o clipe da música mudou; selecione-o de novo"; }
  var antigoIn = achado.inPoint, antigoOut = achado.outPoint, antigoEnd = achado.end;
  try {
    var ti = new Time(); ti.seconds = sourceIn; achado.inPoint = ti;
    var to = new Time(); to.seconds = sourceOut; achado.outPoint = to;
    var te = new Time(); te.seconds = achado.start.seconds + (sourceOut - sourceIn); achado.end = te;
  } catch (eA) {
    try { achado.inPoint = antigoIn; achado.outPoint = antigoOut; achado.end = antigoEnd; } catch (eR) {}
    return "ERRO não consegui aplicar o recorte da música: " + eA;
  }
  var relido = _edRespostaTrilha(seq, achado, track);
  if (Math.abs(relido.sourceIn - sourceIn) > 0.002 ||
      Math.abs(relido.sourceOut - sourceOut) > 0.002 ||
      Math.abs(relido.startSeq - start) > 0.002) {
    try { achado.inPoint = antigoIn; achado.outPoint = antigoOut; achado.end = antigoEnd; }
    catch (eVolta) {
      return "ERRO o Premiere não confirmou o recorte e não restaurou o anterior: " + eVolta;
    }
    return "ERRO o Premiere não confirmou o recorte pedido; restaurei o anterior";
  }
  return "OK " + _json(relido);
}

/* Posição do playhead (segundos) — pro editor cravar o "1". */
function editarPlayhead(sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  try { return "OK " + seq.getPlayerPosition().seconds; }
  catch (e) { return "ERRO " + e; }
}

/* ---------------- GRADE (markers por camada) ---------------- */

function _limparGrid(seq, nome) {
  // nome vazio -> limpa TODOS os grids (qualquer marker cujo nome começa com "grid").
  var apagar = [], m = seq.markers.getFirstMarker();
  while (m) {
    var bate = nome ? (m.name === nome) : (m.name && m.name.indexOf("grid") === 0);
    if (bate) { apagar.push(m); }
    m = seq.markers.getNextMarker(m);
  }
  for (var i = 0; i < apagar.length; i++) { seq.markers.deleteMarker(apagar[i]); }
  return apagar.length;
}

/* Markers de `inicio` a `fim`, passo = (60/bpm)*passoFator, nome próprio da camada,
   cor por índice (0-7, as 8 do Premiere). teto = corte de segurança (default 4000).
   Reconstrói SÓ este grid (limpa o mesmo nome antes) — nunca mexe nos outros. */
function editarGerarGrid(bpmStr, inicioStr, fimStr, passoStr, nome, corIdxStr, tetoStr, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var bpm = _num(bpmStr), inicio = _num(inicioStr), fim = _num(fimStr);
  var passoFator = _num(passoStr, 1), corIdx = parseInt(corIdxStr, 10);
  var teto = parseInt(tetoStr, 10); if (isNaN(teto) || teto <= 0) { teto = 4000; }
  if (isNaN(corIdx)) { corIdx = 0; }
  if (!(bpm > 0)) { return "ERRO BPM inválido"; }
  nome = nome || "grid";
  _limparGrid(seq, nome);
  var passo = (60.0 / bpm) * passoFator;
  if (!(passo > 0)) { return "ERRO passo inválido"; }
  if (!(fim > inicio)) {
    // sem fim válido: usa o fim da sequência
    var f = seq.end / TICKS_POR_S;
    fim = (f > inicio) ? f : (inicio + 600);
  }
  var n = 0;
  for (var t = inicio; t <= fim + 0.001 && n < teto; t += passo) {
    if (t < 0) { continue; }
    var m = seq.markers.createMarker(t);
    m.name = nome;
    try { m.setColorByIndex(corIdx); } catch (e2) {}
    n++;
  }
  var estourou = (t <= fim + 0.001) ? " (teto " + teto + " atingido)" : "";
  return "OK " + n + " markers · passo " + passo.toFixed(3) + "s" + estourou;
}

function _editarCorMarker(m) {
  try { return Number(m.getColorByIndex()); } catch (e) { return -1; }
}

function _editarMarkersDetalhados(seq) {
  var brutos = [], m = null, ordem = 0;
  try { m = seq.markers.getFirstMarker(); }
  catch (eL) { throw new Error("não consegui ler os marcadores desta timeline: " + eL); }
  while (m) {
    var inicio = -1, fim = -1, nome = "", comentario = "", tipo = "", guid = "";
    try { inicio = Number(m.start.seconds); } catch (eI) { inicio = -1; }
    try { fim = Number(m.end.seconds); } catch (eF) { fim = inicio; }
    try { nome = String(m.name == null ? "" : m.name); } catch (eN) {}
    try { comentario = String(m.comments == null ? "" : m.comments); } catch (eC) {}
    try { tipo = String(m.type == null ? "" : m.type); } catch (eT) {}
    try { guid = String(m.guid == null ? "" : m.guid); } catch (eG) {}
    if (inicio >= 0 && isFinite(inicio)) {
      brutos.push({ ref: m, guid: guid, t: inicio,
        fim: (fim >= inicio && isFinite(fim)) ? fim : inicio,
        nome: nome, comentario: comentario, tipo: tipo,
        cor: _editarCorMarker(m), ordem: ordem });
    }
    ordem++;
    try { m = seq.markers.getNextMarker(m); } catch (eNx) { m = null; }
  }
  brutos.sort(function (a, b) { return a.t === b.t ? a.ordem - b.ordem : a.t - b.t; });
  return brutos;
}

/* Conta markers presos na mídia dos clipes sem misturá-los à régua da sequência.
   Áudio e vídeo ligados normalmente apontam para o mesmo ProjectItem; por isso o
   item é contado uma vez por nodeId/caminho, sem transformar nada automaticamente. */
function _editarMarkersDeClipes(seq) {
  var vistos = {}, refsSemId = [], total = 0;
  function jaVisto(item) {
    var chave = "", path = "";
    try { chave = String(item.nodeId || ""); } catch (eId) { chave = ""; }
    if (!chave) {
      try { path = _edCaminho(item.getMediaPath() || ""); } catch (ePath) { path = ""; }
      if (path) { chave = "path:" + path.toLowerCase(); }
    } else { chave = "node:" + chave; }
    if (chave) {
      if (vistos[chave]) { return true; }
      vistos[chave] = true; return false;
    }
    for (var iR = 0; iR < refsSemId.length; iR++) {
      if (refsSemId[iR] === item) { return true; }
    }
    refsSemId.push(item); return false;
  }
  function contar(colecao) {
    var n = 0, marker = null;
    if (!colecao) { return 0; }
    try { marker = colecao.getFirstMarker(); } catch (eFirst) { return 0; }
    while (marker) {
      n++;
      try { marker = colecao.getNextMarker(marker); } catch (eNext) { marker = null; }
    }
    return n;
  }
  function varrer(tracks) {
    if (!tracks) { return; }
    var numTracks = Number(tracks.numTracks) || 0;
    for (var t = 0; t < numTracks; t++) {
      var clips = tracks[t] && tracks[t].clips;
      var numItems = clips ? (Number(clips.numItems) || 0) : 0;
      for (var c = 0; c < numItems; c++) {
        var item = null;
        try { item = clips[c].projectItem; } catch (eItem) { item = null; }
        if (!item || jaVisto(item)) { continue; }
        try { total += contar(item.getMarkers()); } catch (eMarkers) {}
      }
    }
  }
  varrer(seq.videoTracks); varrer(seq.audioTracks);
  return total;
}

/* Todos os markers da timeline contam como corte. Não existe filtro por nome,
   cor ou autoria e não existe deduplicação: limpar a régua antes é decisão do
   editor. Mantemos o contrato legado "OK n|csv" para os consumidores antigos. */
function editarLerMarkers(nomeGridExcluir, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var brutos, txt = [];
  try { brutos = _editarMarkersDetalhados(seq); }
  catch (eL) { return "ERRO " + eL.message; }
  for (var i = 0; i < brutos.length; i++) { txt.push(brutos[i].t.toFixed(3)); }
  return "OK " + brutos.length + "|" + txt.join(",");
}

/* Contrato rico usado pelo Montar ▸ Som. GUID, cor e ordem permitem provar que
   quantizar/promover alterou o mesmo marker em vez de apagar e criar outro. */
function editarLerMarkersDetalhados(sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  try {
    var brutos = _editarMarkersDetalhados(seq), out = [];
    for (var i = 0; i < brutos.length; i++) {
      out.push({ guid: brutos[i].guid, t: brutos[i].t, fim: brutos[i].fim,
        nome: brutos[i].nome, comentario: brutos[i].comentario,
        tipo: brutos[i].tipo, cor: brutos[i].cor, ordem: i });
    }
    return "OK " + _json({ sequenceId: String(seq.sequenceID || ""), markers: out });
  } catch (e) { return "ERRO " + e.message; }
}

function _editarDefinirTempoMarker(m, inicio, fim) {
  // Medido no Premiere 26.2 (Fatia 2): Marker.start = Time devolve
  // "Illegal Parameter type"; o setter aceito é o número em segundos. O
  // fallback com Time fica só para hosts/harnesses que implementam o contrato
  // antigo. `m.start.seconds = x` não lança, mas também não move (no-op).
  try {
    m.start = inicio; m.end = fim;
    if (Math.abs(Number(m.start.seconds) - inicio) < 0.000001 &&
        Math.abs(Number(m.end.seconds) - fim) < 0.000001) { return; }
  } catch (eN) {}
  var a = new Time(), b = new Time();
  a.seconds = inicio; b.seconds = fim;
  m.start = a; m.end = b;
}

/* Move em duas fases (posição técnica distante -> destino) para nunca encostar
   temporariamente um marker no outro. O plano pode ser PARCIAL (spec da
   quantização 2026-08-06: marker sem batida confiável, ou fora de qualquer
   música, fica onde está) — cada item casa com o marker da timeline pelo GUID,
   nunca por posição. Se qualquer escrita/validação falhar (ordem global
   mudou, dois markers no mesmo ponto), os tempos originais voltam. */
function editarQuantizarMarkers(planoJson, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var plano = _parse(planoJson);
  if (!(plano instanceof Array) && Object.prototype.toString.call(plano) !== "[object Array]") {
    return "ERRO nenhum marker para quantizar";
  }
  if (!plano.length) { return "ERRO nenhum marker para quantizar"; }
  var atuais;
  try { atuais = _editarMarkersDetalhados(seq); }
  catch (eL) { return "ERRO " + eL.message; }
  var porGuid = {}, ordemAntes = [], maior = 0, i;
  for (i = 0; i < atuais.length; i++) {
    porGuid[String(atuais[i].guid || "")] = atuais[i];
    ordemAntes.push(atuais[i].guid);
    if (atuais[i].fim > maior) { maior = atuais[i].fim; }
  }
  // O marker vive em frames: o alvo da régua desce pro FRAME mais próximo do
  // tick (pedido do dono, 18/08 — com fps nunca é exato, mas é o frame certo).
  // O passo mínimo da régua 1/16 (75ms a 200 BPM) é maior que um frame (42ms a
  // 24fps), então o arredondamento nunca junta dois alvos distintos.
  var fps = 0;
  try { fps = TICKS_POR_S / Number(seq.timebase); } catch (eFps) { fps = 0; }
  if (!isFinite(fps) || fps <= 0) { fps = 0; }
  var escolhidos = [], antes = [], alvos = [], anterior = -1;
  for (i = 0; i < plano.length; i++) {
    var p = plano[i] || {}, alvo = Number(p.para), g = String(p.guid || "");
    if (!isFinite(alvo) || alvo < 0) { return "ERRO plano de quantização inválido"; }
    if (fps) { alvo = Math.round(alvo * fps) / fps; }
    if (!g || !porGuid.hasOwnProperty(g)) {
      return "ERRO os markers da timeline mudaram antes da quantização; nada foi mexido — leia os markers de novo";
    }
    if (i && !(alvo > anterior + 0.000001)) {
      return "ERRO dois markers cairiam no mesmo ponto; nada foi mexido";
    }
    anterior = alvo;
    escolhidos.push(porGuid[g]);
    antes.push({ inicio: porGuid[g].t, fim: porGuid[g].fim });
    alvos.push(alvo);
    if (alvo > maior) { maior = alvo; }
  }
  try {
    var baseTemp = maior + 60.0;
    for (i = 0; i < escolhidos.length; i++) {
      var dur = Math.max(0.001, antes[i].fim - antes[i].inicio);
      _editarDefinirTempoMarker(escolhidos[i].ref, baseTemp + i * 0.1,
        baseTemp + i * 0.1 + dur);
    }
    for (i = 0; i < escolhidos.length; i++) {
      var durFinal = Math.max(0.001, antes[i].fim - antes[i].inicio);
      _editarDefinirTempoMarker(escolhidos[i].ref, alvos[i], alvos[i] + durFinal);
    }
    var depois = _editarMarkersDetalhados(seq), ordemDepois = [], temposDepois = [];
    if (depois.length !== atuais.length) { throw new Error("um marker sumiu durante a quantização"); }
    for (i = 0; i < depois.length; i++) {
      ordemDepois.push(depois[i].guid); temposDepois.push(depois[i].t);
      if (ordemDepois[i] !== ordemAntes[i]) { throw new Error("a ordem dos markers mudou"); }
      if (i && !(temposDepois[i] > temposDepois[i - 1] + 0.000001)) {
        throw new Error("dois markers ficaram no mesmo ponto");
      }
    }
    return "OK " + _json({ antes: escolhidos.length, depois: depois.length,
      ordemAntes: ordemAntes, ordemDepois: ordemDepois, temposDepois: temposDepois });
  } catch (e) {
    for (i = 0; i < escolhidos.length; i++) {
      try { _editarDefinirTempoMarker(escolhidos[i].ref, antes[i].inicio, antes[i].fim); } catch (eV) {}
    }
    return "ERRO não consegui quantizar; restaurei os markers: " + e.message;
  }
}

/* Apaga TODOS os markers da sequência, em LOTE (padrão do editarLimparGridLote:
   deleteMarker custa ~25ms cada — milhares numa chamada só estouram o watchdog
   do evalScript; o painel chama isto em loop até restar 0). A confirmação com
   o editor acontece no painel, ANTES da primeira chamada. */
function editarApagarMarkersLote(maxStr, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var max = parseInt(maxStr, 10); if (isNaN(max) || max <= 0) { max = 400; }
  var apagar = [], restam = 0, m = null;
  try { m = seq.markers.getFirstMarker(); }
  catch (e0) { return "ERRO não consegui ler os marcadores desta timeline: " + e0; }
  while (m) {
    if (apagar.length < max) { apagar.push(m); } else { restam++; }
    try { m = seq.markers.getNextMarker(m); } catch (e1) { m = null; }
  }
  for (var i = 0; i < apagar.length; i++) {
    try { seq.markers.deleteMarker(apagar[i]); } catch (e2) {}
  }
  return "OK " + '{"apagados":' + apagar.length + ',"restam":' + restam + '}';
}

/* Apaga SÓ os markers cujo GUID está na lista (csv), em lote de `max`. É o que
   deixa o painel apagar «os meus markers» preservando as guias da batida
   (grid_*) e as sugestões («trilha») — ou qualquer outro recorte por
   proveniência — sem depender de nome nem de cor. Mesmo contrato de lote do
   editarApagarMarkersLote: {apagados, restam}; o painel repete até restar 0. */
function editarApagarMarkersPorGuid(guidsCsv, maxStr, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var max = parseInt(maxStr, 10); if (isNaN(max) || max <= 0) { max = 400; }
  var brutos = String(guidsCsv || "").split(","), quer = {}, i, pedidos = 0;
  for (i = 0; i < brutos.length; i++) {
    var g = String(brutos[i]).replace(/^\s+|\s+$/g, "");
    if (g) { quer[g] = true; pedidos++; }
  }
  if (!pedidos) { return "ERRO nenhum guid para apagar"; }
  var apagar = [], restam = 0, m = null;
  try { m = seq.markers.getFirstMarker(); }
  catch (e0) { return "ERRO não consegui ler os marcadores desta timeline: " + e0; }
  while (m) {
    var guid = "";
    try { guid = String(m.guid == null ? "" : m.guid); } catch (eG) { guid = ""; }
    if (guid && quer[guid]) {
      if (apagar.length < max) { apagar.push(m); } else { restam++; }
    }
    try { m = seq.markers.getNextMarker(m); } catch (e1) { m = null; }
  }
  for (i = 0; i < apagar.length; i++) {
    try { seq.markers.deleteMarker(apagar[i]); } catch (e2) {}
  }
  return "OK " + '{"apagados":' + apagar.length + ',"restam":' + restam + '}';
}

/* Plano B medido no Premiere 26.2: o host não expõe marker selecionado. O
   playhead precisa estar sobre um marker (tolerância de um frame); a promoção
   muda somente a cor para roxo, índice 2, preservando GUID e quantidade. */
function editarPromoverMarkerDrop(sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var playhead = -1, fps = 0;
  try { playhead = Number(seq.getPlayerPosition().seconds); } catch (eP) {}
  try { fps = TICKS_POR_S / Number(seq.timebase); } catch (eF) {}
  if (!(playhead >= 0 && isFinite(playhead))) { return "ERRO não consegui ler o playhead"; }
  var markers;
  try { markers = _editarMarkersDetalhados(seq); } catch (eL) { return "ERRO " + eL.message; }
  var tol = fps > 0 ? (1.0 / fps + 0.001) : 0.05, melhor = null, dist = 1e9, i;
  for (i = 0; i < markers.length; i++) {
    var d = Math.abs(markers[i].t - playhead);
    if (d < dist) { dist = d; melhor = markers[i]; }
  }
  if (!melhor || dist > tol) {
    return "ERRO ponha o playhead sobre um marker e tente de novo";
  }
  try { melhor.ref.setColorByIndex(2); }
  catch (eC) { return "ERRO não consegui mudar a cor desse marker"; }
  var total = 0;
  try {
    markers = _editarMarkersDetalhados(seq);
    for (i = 0; i < markers.length; i++) { if (markers[i].cor === 2) { total++; } }
  } catch (eR) {}
  return "OK " + _json({ guid: melhor.guid, t: melhor.t, cor: 2, totalDrops: total });
}

/* TRILHA VIRTUAL (pedido 2026-08-02): a trilha da edição pode ser DUAS músicas
   cortadas e reordenadas na mão. Em vez de exigir um arquivo de música (ou pedir
   pro editor exportar a mixagem), lemos os clipes de áudio da sequência pela API
   nativa — zero export, zero alteração. Quem decide o que é música e o que é
   áudio de câmera é o brain (lá dá pra testar sem Premiere); aqui a gente só
   RELATA o que existe.
   `sequenceId` (opcional) crava QUAL timeline ler: o editor pode ter outra aba
   em foco (uma sequência de música, por exemplo) e ler a errada seria pior que
   não ler. Sem ele, vale a ativa.
   -> "OK {sequenceId, sequenceName, fps, fim_s, clipes:[...]}" | "ERRO <msg>". */
function editarLerTrilhaTimeline(sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) {
    return String(sequenceId || "") ? "ERRO não achei essa timeline no projeto"
                                    : "ERRO sem sequência ativa";
  }
  var fps = 0;
  try { fps = TICKS_POR_S / Number(seq.timebase); } catch (eF) { fps = 0; }
  if (!(fps > 0 && isFinite(fps))) { fps = 0; }
  var clipes = [], fim = 0;
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t], muda = false;
    try { muda = !!tr.isMuted(); } catch (eM) { muda = false; }
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c], path = "", nome = "", porNome = false;
      try { path = _edCaminho(cl.projectItem.getMediaPath() || ""); } catch (eP) { path = ""; }
      try { nome = String(cl.name || ""); } catch (eN) { nome = ""; }
      // Medido ao vivo (02/08): um clipe de áudio pode vir SEM projectItem (o
      // host não expõe) — foi assim que uma das duas músicas da edição sumiu da
      // leitura, calada. Nesse caso a mídia é procurada pelo NOME do clipe, e a
      // resposta diz que foi assim (o brain avisa quem entrou por aproximação).
      if (!path && nome) {
        var achado = _edItemPorNome(app.project.rootItem, nome);
        if (achado) {
          try { path = _edCaminho(achado.getMediaPath() || ""); } catch (eA) { path = ""; }
          porNome = !!path;
        }
      }
      var desab = false;
      try { desab = (cl.disabled === true); } catch (eD) { desab = false; }
      var ini = 0, fin = 0, si = 0, so = 0;
      try {
        ini = Number(cl.start.seconds); fin = Number(cl.end.seconds);
        si = Number(cl.inPoint.seconds); so = Number(cl.outPoint.seconds);
      } catch (eT) { continue; }
      if (!(isFinite(ini) && isFinite(fin) && fin > ini)) { continue; }
      if (!(isFinite(so) && so > si)) { so = si + (fin - ini); }
      var nodeId = "", itemId = "";
      try { nodeId = String(cl.projectItem.nodeId || ""); } catch (eNi) {}
      try { itemId = String(cl.nodeId || ""); } catch (eIi) {}
      if (fin > fim) { fim = fin; }
      clipes.push({ track: t, path: path, nome: nome, achadoPorNome: porNome,
        startSeq: ini, endSeq: fin, sourceIn: si, sourceOut: so,
        desabilitado: desab, trilhaMuda: muda,
        nodeId: nodeId, trackItemId: itemId });
    }
  }
  var nomeSeq = "";
  try { nomeSeq = String(seq.name || ""); } catch (eS) { nomeSeq = ""; }
  var markers = [];
  try {
    var detalhados = _editarMarkersDetalhados(seq);
    for (var iM = 0; iM < detalhados.length; iM++) {
      markers.push({ guid: detalhados[iM].guid, t: detalhados[iM].t,
        fim: detalhados[iM].fim, nome: detalhados[iM].nome,
        comentario: detalhados[iM].comentario, tipo: detalhados[iM].tipo,
        cor: detalhados[iM].cor, ordem: iM });
    }
  } catch (eMk) { markers = []; }
  return "OK " + _json({ sequenceId: String(seq.sequenceID || ""),
    sequenceName: nomeSeq, fps: fps, fim_s: fim, clipes: clipes, markers: markers,
    markersDeClipes: _editarMarkersDeClipes(seq) });
}

/* Marcadores SUGERIDOS pela leitura da trilha (viradas/acentos que o editor não
   marcou). Nome próprio — nunca "grid*", que é da grade do painel — pra ficar
   óbvio na régua quem plantou e pra continuarem contando como corte na leitura
   dos markers. O plantio é ADITIVO: sugestões aceitas antes já são cortes reais
   e não podem sumir ao aceitar um novo lote. Duplicatas exatas são ignoradas.
   Limpar depois: editarLimparGridLote(nome, max).
   -> "OK <n>" | "ERRO <msg>". */
function editarPlantarMarkers(temposCsv, nome, corIdxStr, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  nome = String(nome || "trilha");
  if (nome.indexOf("grid") === 0) {
    return "ERRO nome reservado para as grades do painel";
  }
  var corIdx = parseInt(corIdxStr, 10); if (isNaN(corIdx)) { corIdx = 3; }
  var brutos = String(temposCsv || "").split(","), tempos = [], i;
  for (i = 0; i < brutos.length; i++) {
    var t = parseFloat(brutos[i]);
    if (isFinite(t) && t >= 0) { tempos.push(t); }
  }
  if (!tempos.length) { return "ERRO nenhum tempo válido para marcar"; }
  tempos.sort(function (a, b) { return a - b; });
  var existentes = [];
  try {
    var atuais = _editarMarkersDetalhados(seq);
    for (i = 0; i < atuais.length; i++) { existentes.push(atuais[i].t); }
  } catch (eL) {}
  var n = 0;
  for (i = 0; i < tempos.length; i++) {
    if (i && (tempos[i] - tempos[i - 1]) < 0.001) { continue; }
    var repetido = false;
    for (var j = 0; j < existentes.length; j++) {
      if (Math.abs(tempos[i] - existentes[j]) < 0.001) { repetido = true; break; }
    }
    if (repetido) { continue; }
    var m = seq.markers.createMarker(tempos[i]);
    m.name = nome;
    try { m.setColorByIndex(corIdx); } catch (eC) {}
    existentes.push(tempos[i]);
    n++;
  }
  return "OK " + n;
}

/* Compat: editarLimparGrid([nome]) — sem nome limpa tudo. */
function editarLimparGrid(nome, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  return "OK " + _limparGrid(seq, nome || "") + " markers removidos";
}

/* Limpa em LOTE: apaga até `max` markers do grid `nome` (vazio = todos os grids)
   e diz quantos restam. deleteMarker custa ~25ms cada — uma grade de milhares
   estoura o watchdog do evalScript se apagada numa chamada só; o painel chama
   isto em loop até restar 0. */
function editarLimparGridLote(nome, maxStr, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var max = parseInt(maxStr, 10); if (isNaN(max) || max <= 0) { max = 400; }
  nome = String(nome || "");
  var apagar = [], restam = 0, m = seq.markers.getFirstMarker();
  while (m) {
    var bate = nome ? (m.name === nome) : (m.name && m.name.indexOf("grid") === 0);
    if (bate) { if (apagar.length < max) { apagar.push(m); } else { restam++; } }
    m = seq.markers.getNextMarker(m);
  }
  for (var i = 0; i < apagar.length; i++) { seq.markers.deleteMarker(apagar[i]); }
  return "OK " + '{"apagados":' + apagar.length + ',"restam":' + restam + '}';
}

/* Snap por REGIÃO: cada clipe de vídeo selecionado é atraído pela camada dona do
   seu início (região [inicio, fim)). camadasJson = [{inicio, fim, passo_s}].
   magnetico="1": o 1º snapa na sua grade e os seguintes COLAM no anterior. */
function editarSnap(camadasJson, magneticoStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var regs = _parse(camadasJson);
  if (!(regs instanceof Array) || !regs.length) {
    return "ERRO sem grade (adicione uma camada antes do snap)";
  }
  var magnetico = magneticoStr === "1";

  var sel = [];
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var s = false;
      try { s = cl.isSelected(); } catch (e) { s = false; }
      if (s) { sel.push(cl); }
    }
  }
  if (!sel.length) { return "ERRO nenhum clipe de vídeo selecionado"; }
  sel.sort(function (a, b) { return a.start.seconds - b.start.seconds; });

  var movidos = 0, falhas = 0, cursor = null;
  for (var i = 0; i < sel.length; i++) {
    var cl2 = sel[i];
    var st = cl2.start.seconds;
    var dur = cl2.end.seconds - st;
    var alvo;
    if (magnetico && cursor !== null) {
      alvo = cursor;                                  // cola no anterior
    } else {
      var reg = _regiaoDe(regs, st);
      var passo = reg.passo_s;
      alvo = reg.inicio + Math.round((st - reg.inicio) / passo) * passo;
      if (alvo < 0) { alvo = 0; }
    }
    if (_moverClip(cl2, alvo, dur)) { movidos++; } else { falhas++; }
    cursor = alvo + dur;
  }
  return "OK " + movidos + " movidos" + (falhas ? " · " + falhas +
    " falharam (track bloqueada?)" : "");
}

function _regiaoDe(regs, t) {
  // região que contém t; se nenhuma contém, a mais próxima pela fronteira.
  var melhor = regs[0], distMin = 1e12;
  for (var i = 0; i < regs.length; i++) {
    var r = regs[i];
    if (t >= r.inicio && t < r.fim) { return r; }
    var d = Math.min(Math.abs(t - r.inicio), Math.abs(t - r.fim));
    if (d < distMin) { distMin = d; melhor = r; }
  }
  return melhor;
}

function _moverClip(cl, novoInicioS, durS) {
  try {
    var delta = novoInicioS - cl.start.seconds;
    if (Math.abs(delta) < 0.0005) { return true; }
    try {                                    // caminho 1: move(delta) (PPro 14+)
      cl.move(delta);
      return true;
    } catch (e1) {                           // caminho 2: start/end graváveis
      var t1 = new Time(); t1.seconds = novoInicioS;
      var t2 = new Time(); t2.seconds = novoInicioS + durS;
      cl.end = t2;
      cl.start = t1;
      return true;
    }
  } catch (e) { return false; }
}

/* Move os itens de ÁUDIO selecionados por `delta` segundos (assentar música etc). */
function editarMoverAudioSelecionado(deltaStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var delta = _num(deltaStr);
  var movidos = 0, falhas = 0;
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var s = false;
      try { s = cl.isSelected(); } catch (e) { s = false; }
      if (!s) { continue; }
      var dur = cl.end.seconds - cl.start.seconds;
      if (_moverClip(cl, cl.start.seconds + delta, dur)) { movidos++; } else { falhas++; }
    }
  }
  if (!movidos && !falhas) { return "ERRO nenhum clipe de áudio selecionado"; }
  return "OK " + movidos + " movidos" + (falhas ? " · " + falhas + " falharam" : "");
}

/* Posições atuais de uma lista de chaves (nodeId OU caminho) — pra vigia de música.
   chavesJson = ["nodeId-ou-path", ...]  ->  [{chave, start}] (start=-1 se sumiu). */
function editarVigiaCamadas(chavesJson, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var chaves = _parse(chavesJson);
  if (!(chaves instanceof Array)) { return "ERRO json inválido"; }
  var achados = {}, querNode = {}, querPath = {}, precisaCaminho = false, faltam = 0;
  for (var q = 0; q < chaves.length; q++) {
    var chave = String(chaves[q] || "");
    var ehPath = chave.indexOf("/") >= 0 || chave.indexOf("\\") >= 0;
    var mapa = ehPath ? querPath : querNode;
    var chaveBusca = ehPath ? _edCaminho(chave).toLowerCase() : chave;
    if (!mapa[chaveBusca]) { mapa[chaveBusca] = true; faltam++; }
    if (ehPath) { precisaCaminho = true; }
  }
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var nid = "", pth = "";
      try { nid = cl.projectItem.nodeId || ""; } catch (e) {}
      var st = cl.start.seconds;
      if (nid && querNode[nid] && achados["n:" + nid] === undefined) {
        achados["n:" + nid] = _edRespostaTrilha(seq, cl, t); faltam--;
      }
      if (precisaCaminho) {
        try { pth = cl.projectItem.getMediaPath() || ""; } catch (e2) {}
        pth = _edCaminho(pth).toLowerCase();
        if (pth && querPath[pth] && achados["p:" + pth] === undefined) {
          achados["p:" + pth] = _edRespostaTrilha(seq, cl, t); faltam--;
        }
      }
      if (faltam <= 0) { break; }
    }
    if (faltam <= 0) { break; }
  }
  var out = [];
  for (var i = 0; i < chaves.length; i++) {
    var k = chaves[i];
    var v = achados["n:" + k];
    if (v === undefined) { v = achados["p:" + _edCaminho(k).toLowerCase()]; }
    if (v === undefined) { out.push({ chave: k, start: -1 }); }
    else {
      v.chave = k;
      v.start = v.startSeq;
      out.push(v);
    }
  }
  return "OK " + _json(out);
}

/* ---------------- DUMP da timeline ativa (timeline.json do CONTRATO) --------- */
/* Miolo por-sequência: monta o objeto { seq:{...}, video:[...], audio:[...] } de
   UMA sequência qualquer. Reusado pelo dump da ativa (editarDumpTimeline) e pelo
   dump do projeto inteiro (editarDumpProjeto, usados geral — spec §F2.2). */
function _dumpUmaSequencia(seq) {
  var fps = 29.97, w = 1920, h = 1080;
  try {
    var s = seq.getSettings();
    if (s) {
      try { fps = TICKS_POR_S / s.videoFrameRate.ticks; } catch (e1) {}
      try { w = s.videoFrameWidth; h = s.videoFrameHeight; } catch (e2) {}
    }
  } catch (e) {}
  // Divisão NÃO lança: com .ticks ausente/vazio (getSettings incompleto) o fps
  // vira NaN em silêncio e o dump inteiro deixava de ser JSON. Volta ao padrão.
  if (!(fps > 0)) { fps = 29.97; }
  if (!(w > 0)) { w = 1920; }
  if (!(h > 0)) { h = 1080; }
  var in_s = 0, out_s = 0, ph = 0;
  try { in_s = seq.getInPointAsTime().seconds; } catch (e3) {
    try { in_s = _num(seq.getInPoint()); } catch (e3b) {}
  }
  try { out_s = seq.getOutPointAsTime().seconds; } catch (e4) {
    try { out_s = _num(seq.getOutPoint()); } catch (e4b) {}
  }
  try { ph = seq.getPlayerPosition().seconds; } catch (e5) {}
  if (!(ph >= 0)) { ph = 0; }
  // sem in/out marcado, o Premiere devolve uma SENTINELA (in ~ -400000s; medido
  // ao vivo 2026-07-10). Normaliza pra 0,0 = "sem região" pra não envenenar quem
  // lê out_s > in_s (livre.js, fluxo.js, autofill). Região real sempre tem in>=0
  // e out>in, então nunca colide com uma marcação legítima.
  if (in_s < 0 || !(out_s > in_s)) { in_s = 0; out_s = 0; }

  function coletar(tracks) {
    var arr = [];
    for (var t = 0; t < tracks.numTracks; t++) {
      var tr = tracks[t];
      var bloqueada = false;
      try { bloqueada = tr.isLocked(); } catch (eL) {}
      for (var c = 0; c < tr.clips.numItems; c++) {
        var cl = tr.clips[c];
        var nodeId = "", nome = "", path = "", sel = false, dis = false, proxy = "";
        try { nodeId = cl.projectItem.nodeId || ""; } catch (e6) {}
        try { nome = cl.name || ""; } catch (e7) {}
        try { path = cl.projectItem.getMediaPath() || ""; } catch (e8) {}
        try { sel = cl.isSelected(); } catch (e9) {}
        try { dis = cl.disabled === true; } catch (e10) {}
        // wp9: o proxy anexado no projeto (hasProxy/getProxyPath) viaja no
        // dump — «Usar seleção da timeline» confere proxies por ele. O host
        // devolve o próprio caminho da mídia quando não há proxy: filtrado.
        try {
          var pi = cl.projectItem;
          if (pi && pi.hasProxy && pi.hasProxy()) {
            var pp = pi.getProxyPath ? pi.getProxyPath() : "";
            if (typeof pp === "string" && pp !== "" && pp !== "0" &&
                String(pp).toLowerCase() !== String(path).toLowerCase()) { proxy = String(pp); }
          }
        } catch (e11) {}
        arr.push({
          track: t, clipIndex: c, nodeId: nodeId, nome: nome, path: path, proxy: proxy,
          start: cl.start.seconds, end: cl.end.seconds,
          inPoint: cl.inPoint.seconds, selecionado: sel, desabilitado: dis,
          bloqueada: bloqueada,
          // item composto (aninhada/subsequência/ajuste/título): getMediaPath()
          // volta vazio. O front decide o que aceita (livre.js resolverAlvosTimeline).
          composto: !path
        });
      }
    }
    return arr;
  }
  var sequenceID = "";
  try { sequenceID = String(seq.sequenceID || ""); } catch (eID) {}
  return {
    seq: { nome: seq.name, sequenceID: sequenceID, fps: fps, w: w, h: h,
      in_s: in_s, out_s: out_s, playhead_s: ph },
    video: coletar(seq.videoTracks),
    audio: coletar(seq.audioTracks)
  };
}

function editarDumpTimeline(sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  return "OK " + _json(_dumpUmaSequencia(seq));
}

/* Dump de TODAS as sequências do projeto: usados no projeto inteiro (spec §F2.2).
   Mesmo miolo por-sequência; marca qual é a ativa pra o front separar os dois
   níveis ("usado" nesta × "usado geral" em outra). Mesmo envelope "OK " + JSON. */
function _edSequenciaTecnica(nome) {
  var n = String(nome || "").toUpperCase()
    .replace(/[\u25B8_-]+/g, " ").replace(/\s+/g, " ");
  if (/\bDECUPADO (OURO|FALA)\b/.test(n)) { return true; }
  return n.indexOf("DECUPA.VIDEO") >= 0 && /\bBRUTOS\b/.test(n);
}
function editarDumpProjeto() {
  try {
    var ativa = _seqAtiva();
    var out = { ativaId: ativa ? String(ativa.sequenceID) : "", seqs: [] };
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      var s = app.project.sequences[i];
      if (_edSequenciaTecnica(s.name)) { continue; }
      var d = _dumpUmaSequencia(s);
      d.seq.nome = String(s.name || "");
      out.seqs.push(d);
    }
    return "OK " + _json(out);
  } catch (e) { return "ERRO " + e; }
}

/* Adota a fala que o editor JA cortou na timeline. Le somente os clipes de
   audio selecionados e reencontra o video correspondente pela midia, tempo e
   inPoint. Nada e movido, aparado, copiado ou selecionado por esta funcao. */
function editarCapturarFalaSelecionada() {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa; nada foi alterado"; }
  var fps = 30;
  try { fps = TICKS_POR_S / parseFloat(seq.getSettings().videoFrameRate.ticks); }
  catch (eFps) {}
  if (!(fps > 0)) { fps = 30; }
  var tol = Math.max(0.003, 1.1 / fps);

  function _path(cl) {
    var p = "";
    try { p = String(cl.projectItem.getMediaPath() || ""); } catch (eP) {}
    return _edCaminho(p);
  }
  function _node(cl) {
    try { return String(cl.nodeId || ""); } catch (eN) { return ""; }
  }
  function _mediaNode(cl) {
    try { return String(cl.projectItem.nodeId || ""); } catch (eM) { return ""; }
  }
  function _numeroTempo(cl, nome) {
    try { return parseFloat(cl[nome].seconds); } catch (eT) { return NaN; }
  }
  function _videoCorrespondente(audio) {
    var melhor = null, melhorErro = 1e18;
    var ap = _path(audio).toLowerCase();
    var a0 = _numeroTempo(audio, "start"), a1 = _numeroTempo(audio, "end");
    var ai = _numeroTempo(audio, "inPoint");
    for (var vt = 0; vt < seq.videoTracks.numTracks; vt++) {
      var tr = seq.videoTracks[vt];
      for (var vc = 0; vc < tr.clips.numItems; vc++) {
        var v = tr.clips[vc];
        if (!ap || _path(v).toLowerCase() !== ap) { continue; }
        var v0 = _numeroTempo(v, "start"), v1 = _numeroTempo(v, "end");
        var vi = _numeroTempo(v, "inPoint");
        if (!(v0 <= a0 + tol && v1 >= a1 - tol)) { continue; }
        var fonteNoInicio = vi + (a0 - v0);
        var erro = Math.abs(fonteNoInicio - ai) + Math.abs(v0 - a0) * 0.001;
        if (erro <= tol && erro < melhorErro) {
          melhorErro = erro;
          melhor = { clip: v, track: vt, clipIndex: vc };
        }
      }
    }
    return melhor;
  }

  var cortes = new Array(), faltouVideo = false;
  for (var at = 0; at < seq.audioTracks.numTracks; at++) {
    var atr = seq.audioTracks[at];
    for (var ac = 0; ac < atr.clips.numItems; ac++) {
      var a = atr.clips[ac], selecionado = false;
      try { selecionado = !!a.isSelected(); } catch (eSel) {}
      if (!selecionado) { continue; }
      var path = _path(a), inicio = _numeroTempo(a, "start");
      var fim = _numeroTempo(a, "end"), entrada = _numeroTempo(a, "inPoint");
      var saida = _numeroTempo(a, "outPoint");
      if (!path || !(isFinite(inicio) && isFinite(fim) && fim > inicio &&
                     isFinite(entrada) && isFinite(saida) && saida > entrada)) {
        return "ERRO um corte de fala não pôde ser identificado; nada foi alterado";
      }
      var video = _videoCorrespondente(a);
      if (!video) { faltouVideo = true; continue; }
      var id = "speechCut_" + at + "_" + ac + "_" + Math.round(inicio * fps);
      cortes.push({
        id: id, sourcePath: path, sourceIn: entrada, sourceOut: saida,
        timelineStart: inicio, timelineEnd: fim,
        audioTrack: at, audioClipIndex: ac, audioNodeId: _node(a),
        mediaNodeId: _mediaNode(a), videoTrack: video.track,
        videoClipIndex: video.clipIndex, videoNodeId: _node(video.clip)
      });
    }
  }
  if (!cortes.length && !faltouVideo) {
    return "ERRO selecione os cortes de áudio da fala na timeline; nada foi alterado";
  }
  if (faltouVideo) {
    return "ERRO um corte de fala não tem vídeo correspondente na mesma posição; nada foi alterado";
  }
  cortes.sort(function (a, b) {
    return a.timelineStart - b.timelineStart || a.audioTrack - b.audioTrack;
  });
  var emendas = new Array();
  for (var i = 1; i < cortes.length; i++) {
    if (cortes[i].timelineStart < cortes[i - 1].timelineEnd - tol) {
      return "ERRO os cortes de fala selecionados se sobrepõem; nada foi alterado";
    }
    emendas.push({
      id: "seam_" + i, at: cortes[i].timelineStart,
      fromCutId: cortes[i - 1].id, toCutId: cortes[i].id, required: true
    });
  }
  var sequenceId = "";
  try { sequenceId = String(seq.sequenceID || ""); } catch (eId) {}
  if (!sequenceId) { return "ERRO não consegui identificar esta timeline; nada foi alterado"; }
  return "OK " + _json({
    schema: 1, mode: "existingTimeline", status: "captured",
    sequenceId: sequenceId, sequenceName: String(seq.name || ""),
    fps: Math.round(fps * 1000) / 1000, cuts: cortes, seams: emendas
  });
}

/* Grade REAL da sequência: conta os markers de grade que EXISTEM e devolve o
   span deles. Fonte da verdade pro Diretor (decisão do editor 2026-07-10): a
   memória guarda só parâmetros; o que vale é o que está NA timeline.
   nome = "grid_<id>" (vazio = qualquer marker cujo nome começa com "grid"). */
function editarLerGrid(nome, sequenceId) {
  var seq = String(sequenceId || "") ? _editarSeqPorId(sequenceId) : _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var n = 0, first = -1, last = -1;
  var m = seq.markers.getFirstMarker();
  while (m) {
    var bate = nome ? (m.name === nome)
                    : (m.name && String(m.name).indexOf("grid") === 0);
    if (bate) {
      n++;
      var t = m.start.seconds;
      if (first < 0 || t < first) { first = t; }
      if (t > last) { last = t; }
    }
    m = seq.markers.getNextMarker(m);
  }
  return "OK " + _json({ n: n, inicio: (first < 0 ? 0 : first), fim: (last < 0 ? 0 : last) });
}

/* ---------------- INSERIR clipes numa track ACIMA (Burst/Autofill) ----------- */
function _acharOuImportar(path, sessaoMidia) {
  var r = midiaAcharOuImportar(path, "DECUPAGEM/IMPORTADOS", sessaoMidia);
  _editarUltimaMidia = r;
  return r && r.item ? r.item : null;
}

/* FALAS precisa de identidade mais estrita que os plantios genéricos: dois
   testes antigos podem deixar homônimos offline no projeto. Ordem fixa:
   caminho exato; equivalente vivo por nome+tamanho; importação do pedido. */
function _edCanonMidiaFala(path) {
  return String(path || "").replace(/^file:\/\/\/?/i, "").replace(/\\/g, "/")
    .replace(/\/+/g, "/").toLowerCase();
}
function _edBaseMidiaFala(path) {
  var partes = _edCanonMidiaFala(path).split("/");
  return partes.length ? partes[partes.length - 1] : "";
}
function _edArquivoMidiaFala(path) {
  try {
    var f = new File(path);
    return { existe: !!f.exists, tamanho: f.exists ? Number(f.length) : -1 };
  } catch (e) { return { existe: false, tamanho: -1 }; }
}
function _edFalaOnline(item) {
  try { return !(typeof item.isOffline === "function" && item.isOffline()); }
  catch (e) { return false; }
}
function _edMastersFala(path) {
  var out = [], achados = null, i, item;
  try {
    if (!app.project.rootItem.findItemsMatchingMediaPath) { return out; }
    achados = app.project.rootItem.findItemsMatchingMediaPath(path, 1);
    for (i = 0; achados && i < achados.length; i++) {
      item = achados[i];
      if (item && _edFalaOnline(item) && typeof item.createSubClip === "function") { out.push(item); break; }
    }
  } catch (e) {}
  return out;
}
function _edAcharOuImportarFala(path, sessaoMidia) {
  var pedido = String(path || ""), canon = _edCanonMidiaFala(pedido);
  var base = _edBaseMidiaFala(pedido), pedidoArq = _edArquivoMidiaFala(pedido);
  var candidatos = [], caminhosEq = [], vistosEq = {}, exatoArvore = null;
  function adicionar(items) {
    for (var a = 0; items && a < items.length; a++) {
      var repetido = false, idNovo = "", idVelho = "";
      try { idNovo = String(items[a].nodeId || ""); } catch (eIN) {}
      for (var b = 0; b < candidatos.length; b++) {
        try { idVelho = String(candidatos[b].nodeId || ""); } catch (eIV) { idVelho = ""; }
        if (candidatos[b] === items[a] || (idNovo && idNovo === idVelho)) { repetido = true; break; }
      }
      if (!repetido) { candidatos.push(items[a]); }
    }
  }
  adicionar(_edMastersFala(pedido));
  var pedidoBarras = pedido.replace(/\//g, "\\");
  if (!candidatos.length && pedidoBarras !== pedido) { adicionar(_edMastersFala(pedidoBarras)); }
  function andar(item) {
    if (!item) { return; }
    var caminho = "", nome = "", offline = false, arq;
    try { caminho = String(item.getMediaPath ? item.getMediaPath() : ""); } catch (eP) { caminho = ""; }
    try { nome = String(item.name || "").toLowerCase(); } catch (eN) { nome = ""; }
    if (caminho && typeof item.createSubClip === "function") {
      if (!candidatos.length && !exatoArvore && _edCanonMidiaFala(caminho) === canon &&
          (!base || nome === base) && _edFalaOnline(item)) {
        exatoArvore = item;
      } else if (pedidoArq.existe && base && nome === base && _edBaseMidiaFala(caminho) === base &&
          _edCanonMidiaFala(caminho) !== canon) {
        try { offline = typeof item.isOffline === "function" && item.isOffline(); } catch (eO) { offline = true; }
        arq = _edArquivoMidiaFala(caminho);
        var chave = _edCanonMidiaFala(caminho);
        if (!offline && arq.existe && arq.tamanho === pedidoArq.tamanho && !vistosEq[chave]) {
          vistosEq[chave] = true; caminhosEq.push(caminho);
        }
      }
    }
    try {
      for (var i = 0; i < item.children.numItems; i++) { andar(item.children[i]); }
    } catch (eC) {}
  }
  try { andar(app.project.rootItem); } catch (eR) {}
  if (!candidatos.length && exatoArvore) { candidatos.push(exatoArvore); }
  for (var c = 0; c < caminhosEq.length; c++) { adicionar(_edMastersFala(caminhosEq[c])); }
  if (candidatos.length) {
    var escolhido = candidatos[0], caminhoEscolhido = "";
    try { caminhoEscolhido = String(escolhido.getMediaPath() || pedido); } catch (eE) { caminhoEscolhido = pedido; }
    _editarUltimaMidia = { pedido: pedido, "final": caminhoEscolhido, existe: true,
      origem: _edCanonMidiaFala(caminhoEscolhido) === canon ? "projeto" : "projeto (mesmo nome e tamanho, online)",
      item: escolhido, candidatos: candidatos };
    return escolhido;
  }
  var resolvido = { pedido: pedido, "final": pedido, existe: pedidoArq.existe,
    origem: pedidoArq.existe ? "disco" : "não encontrado", item: null };
  var r = midiaAcharOuImportar(pedido, "DECUPAGEM/IMPORTADOS", sessaoMidia, resolvido);
  _editarUltimaMidia = r;
  return r && r.item ? r.item : null;
}

function _indexarOcupacaoVideo(seq) {
  var out = {};
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var arr = [], clips = seq.videoTracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) {
      try { arr.push({ inicio: clips[c].start.seconds, fim: clips[c].end.seconds }); } catch (e) {}
    }
    out[t] = arr;
  }
  return out;
}
function _intervaloVideoLivre(ocupacao, track, inicio, fim) {
  var arr = ocupacao[track] || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].inicio < fim - 0.02 && arr[i].fim > inicio + 0.02) { return false; }
  }
  return true;
}
function _registrarOcupacaoVideo(ocupacao, track, inicio, fim) {
  if (!ocupacao[track]) { ocupacao[track] = []; }
  ocupacao[track].push({ inicio: inicio, fim: fim });
}

// setado por _criarTrackVideo quando a troca de sequencia ativa nao confirmou
// (comparado por sequenceID) — o chamador usa isto pra devolver um erro leigo
// especifico em vez do generico "nao consegui criar a faixa".
var _criarTrackVideoSeqErrada = false;

function _criarTrackVideo(seq) {
  // cria 1 faixa de video vazia no TOPO. Retorna true no sucesso.
  // No PP2026 o método do QE é addTracks(numV, vIndex, numA, aChannelType,
  // aIndex, numSub, subChannelType, subIndex) — addVideoTrack() NÃO existe mais
  // (medido ao vivo 2026-07-10: qs.addVideoTrack === undefined; addTracks ok).
  _criarTrackVideoSeqErrada = false;
  var anterior = null, mudou = false, ok = false;
  try {
    anterior = app.project.activeSequence;
    var anteriorID = "", alvoID = "";
    try { anteriorID = anterior ? String(anterior.sequenceID || "") : ""; } catch (eA) {}
    try { alvoID = String(seq.sequenceID || ""); } catch (eS) {}
    if (!alvoID) { return false; }
    if (anteriorID !== alvoID) {
      try { app.project.openSequence(alvoID); } catch (eO) {}
      try { app.project.activeSequence = seq; } catch (eAt) {}
      mudou = true;
      // openSequence/activeSequence= engolem falha (try/catch vazio acima) sem
      // verificar se a ativa REALMENTE virou a alvo. Sem esta conferencia, o QE
      // podia criar a faixa (e o inserirClipes sobrescrever) na sequencia ERRADA
      // — a que estava em foco antes, nao a que o painel pediu.
      var confereID = "";
      try { confereID = String((app.project.activeSequence && app.project.activeSequence.sequenceID) || ""); } catch (eC) {}
      if (confereID !== alvoID) {
        _criarTrackVideoSeqErrada = true;
        if (anterior) {
          try { app.project.openSequence(String(anterior.sequenceID)); } catch (eR0) {}
          try { app.project.activeSequence = anterior; } catch (eRA0) {}
        }
        return false;
      }
    }
    app.enableQE();
    var qs = qe.project.getActiveSequence();
    qs.addTracks(1, seq.videoTracks.numTracks, 0, 1, 0, 0, 1, 0);
    ok = true;
  } catch (e) {}
  if (mudou && anterior) {
    try { app.project.openSequence(String(anterior.sequenceID)); } catch (eR) {}
    try { app.project.activeSequence = anterior; } catch (eRA) {}
  }
  return ok;
}

function _trackAcima(seq) {
  // índice da 1ª track de vídeo VAZIA acima do topo usado; cria uma se preciso.
  var topo = -1;
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    if (seq.videoTracks[t].clips.numItems > 0) { topo = t; }
  }
  var alvo = topo + 1;
  if (alvo < seq.videoTracks.numTracks) { return alvo; }
  // sem track livre acima -> tenta criar 1 (silencioso, como sempre foi). Se o QE
  // não liberar, devolve -1 e o painel oferece a AÇÃO "criar faixa e continuar".
  if (_criarTrackVideo(seq)) { return seq.videoTracks.numTracks - 1; }
  return -1;
}

/* exposto pro painel: cria 1 faixa de vídeo vazia no topo (ação "criar faixa e
   continuar" quando o auto-create silencioso falhou — QE fora de foco etc.). */
function editarCriarTrackVideo(sequenceID) {
  var seq = _editarSeqPorId(sequenceID);
  if (!seq) { return "ERRO a timeline mudou — rode de novo com ela aberta"; }
  var antes = seq.videoTracks.numTracks;
  if (_criarTrackVideo(seq)) {
    return "OK faixa de vídeo criada · agora V" + (antes + 1);
  }
  if (_criarTrackVideoSeqErrada) {
    return "ERRO não consegui ativar a timeline de destino — nada foi inserido";
  }
  return "ERRO não consegui criar a faixa — deixe a sequência em foco no Premiere e tente de novo";
}

var EDITAR_LIXEIRA_UNDO_PREFIX = "[DECUPA.VIDEO-UNDO:v1] LIXEIRA ";
var _editarLixeiraUndoSeq = 0;
var _editarBuscaProjetoInconclusiva = false;

function _editarUndoIndice() {
  try { app.enableQE(); return Number(qe.project.undoStackIndex()); } catch (e) { return -1; }
}

function _editarDesfazerAteIndice(indice, limite) {
  if (!(indice >= 0)) { return false; }
  for (var i = 0; i < Math.max(1, limite); i++) {
    var atual = _editarUndoIndice();
    if (atual === indice) { return true; }
    if (!(atual > indice)) { return false; }
    try { qe.project.undo(); } catch (eU) { return false; }
    try { $.sleep(10); } catch (eS) {}
  }
  return _editarUndoIndice() === indice;
}

function _editarEhBin(item) {
  try {
    if (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) { return true; }
  } catch (e0) {}
  try {
    var t = String(item.type).toUpperCase();
    return t === "BIN" || t === "2";
  } catch (e1) {}
  return false;
}

function _editarProjectItemPorNodeId(wanted) {
  var root = null;
  try { root = app.project.rootItem; } catch (e0) {}
  _editarBuscaProjetoInconclusiva = false;
  if (!wanted || !root) { _editarBuscaProjetoInconclusiva = true; return null; }
  function walk(parent, depth) {
    if (!parent || depth > 40) { _editarBuscaProjetoInconclusiva = true; return null; }
    var children = null, n = 0;
    try { children = parent.children; n = Number(children.numItems); }
    catch (e1) { _editarBuscaProjetoInconclusiva = true; return null; }
    if (!children || !(n >= 0)) { _editarBuscaProjetoInconclusiva = true; return null; }
    for (var i = 0; i < n; i++) {
      var child = null, id = "";
      try { child = children[i]; id = String(child.nodeId || ""); }
      catch (e2) { _editarBuscaProjetoInconclusiva = true; continue; }
      if (!child) { _editarBuscaProjetoInconclusiva = true; continue; }
      if (id === wanted) { return child; }
      if (_editarEhBin(child)) {
        var achado = walk(child, depth + 1);
        if (achado) { return achado; }
      }
    }
    return null;
  }
  return walk(root, 0);
}

/* deleteBin() direto nao apaga subclipe no CEP. O caminho medido no proprio
   projeto e mover o artefato para uma pasta inequivocamente nossa e apagar a
   pasta. A referencia exata protege qualquer ProjectItem do editor. */
function _editarDescartarSubclipVideo(item, master) {
  if (!item || item === master) { return false; }
  var root = null, wanted = "";
  try { root = app.project.rootItem; wanted = String(item.nodeId || ""); } catch (e0) {}
  if (!root || !wanted) { return false; }
  var nomeLixeira = EDITAR_LIXEIRA_UNDO_PREFIX + String(new Date().getTime()) +
    "_" + String(++_editarLixeiraUndoSeq);
  var lixeira = null;
  try { lixeira = root.createBin(nomeLixeira); } catch (e1) {}
  if (!lixeira) {
    try {
      for (var i = root.children.numItems - 1; i >= 0; i--) {
        if (_editarEhBin(root.children[i]) && String(root.children[i].name) === nomeLixeira) {
          lixeira = root.children[i]; break;
        }
      }
    } catch (e2) {}
  }
  if (!lixeira || !_editarEhBin(lixeira)) { return false; }
  try { if (String(lixeira.name) !== nomeLixeira) { return false; } } catch (e3) { return false; }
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
  return !_editarProjectItemPorNodeId(wanted) && !_editarBuscaProjetoInconclusiva;
}

function _editarDescartarPreparadosVideo(preparados) {
  for (var i = 0; i < preparados.length; i++) {
    _editarDescartarSubclipVideo(preparados[i].sub, preparados[i].master);
  }
}

function _editarReciboPreparadosVideo(preparados) {
  var criados = [];
  for (var i = 0; i < preparados.length; i++) {
    var nodeId = "", nome = "";
    try { nodeId = String(preparados[i].sub.nodeId || ""); } catch (e0) {}
    try { nome = String(preparados[i].sub.name || ""); } catch (e1) {}
    if (nodeId && nome) { criados.push({ nodeId: nodeId, nome: nome }); }
  }
  return criados;
}

function _editarLimparCriadosVideo(criados) {
  var removidos = 0, residuos = 0;
  if (!(criados instanceof Array)) { return { removidos: removidos, residuos: residuos }; }
  for (var i = 0; i < criados.length; i++) {
    var recibo = criados[i] || {}, item = _editarProjectItemPorNodeId(String(recibo.nodeId || ""));
    if (!item) {
      if (_editarBuscaProjetoInconclusiva) { residuos++; }
      else { removidos++; }
      continue;
    }
    var nome = "";
    try { nome = String(item.name || ""); } catch (eN) {}
    /* O nodeId e o nome completo vieram do createSubClip desta mesma chamada.
       Se qualquer um divergir, nao chute: preserve o item e relate residuo. */
    if (!recibo.nome || nome !== String(recibo.nome) ||
        nome.indexOf(" DECUPA.VIDEO VIDEO ") < 0) {
      residuos++; continue;
    }
    if (_editarDescartarSubclipVideo(item, null)) { removidos++; }
    else { residuos++; }
  }
  return { removidos: removidos, residuos: residuos };
}

function _editarRollbackInsercao(preparados, undoAntes) {
  var atual = _editarUndoIndice();
  var desfez = atual === undoAntes ||
    (atual > undoAntes && _editarDesfazerAteIndice(undoAntes, atual - undoAntes + 3));
  var limpeza = desfez ? _editarLimparCriadosVideo(_editarReciboPreparadosVideo(preparados)) :
    { removidos: 0, residuos: preparados.length };
  return { desfez: desfez, removidos: limpeza.removidos, residuos: limpeza.residuos };
}

/* Fim real da midia do master, em segundos (0 = desconhecido). Espelha
   _lvLimitesMidia do livre.jsx — cada $.evalFile carrega SO um arquivo. */
function _editarFimMidia(master) {
  // Fim REAL do arquivo, em segundos a partir do inicio da midia (mesma base do
  // inPoint do trackItem). getOutPoint(1) NAO serve de limite: e o OUT marcado
  // no monitor de origem — vivido 02/09, master com OUT em 156,8f de 312f
  // encolhia todo corte do Burst pra 3f. O fim mora nas colunas do projeto
  // (Column.Intrinsic.MediaDuration, em ticks), como le _lvLimitesMidia do
  // livre.jsx — cada $.evalFile carrega SO um arquivo, por isso a copia.
  var fim = 0, v = null;
  try {
    if (master.duration) {
      v = master.duration.seconds !== undefined ? master.duration.seconds : master.duration;
      fim = _num(v);
    }
  } catch (eD) {}
  if (!(fim > 0)) {
    try {
      var colunas = _parse(master.getProjectColumnsMetadata());
      var ids = ["Column.Intrinsic.MediaDuration", "Column.Intrinsic.AudioDuration"];
      for (var p = 0; colunas && p < ids.length && !(fim > 0); p++) {
        for (var c = 0; c < colunas.length; c++) {
          if (String(colunas[c].ColumnID || "") !== ids[p]) { continue; }
          var ticks = Number(colunas[c].ColumnValue);
          if (isFinite(ticks) && ticks > 0) { fim = ticks / TICKS_POR_S; }
          break;
        }
      }
    } catch (eM) {}
  }
  if (!(fim > 0)) {
    // ultimo recurso: pode ser um OUT marcado, mas e melhor que nenhum limite
    try {
      var saida = master.getOutPoint(1);
      fim = saida && saida.seconds !== undefined ? _num(saida.seconds) : _num(saida);
    } catch (eO) {}
  }
  return fim > 0 ? fim : 0;
}

function _editarCriarSubclipVideo(master, it, indice, ticksPorFrame) {
  var inicio = _num(it["in"]), fim = _num(it.out);
  var durF = _num(it.dur_f), tpf = _num(ticksPorFrame);
  if (!master || typeof master.createSubClip !== "function") { return null; }
  var t0 = new Time(), t1 = new Time();
  if (durF > 0 && tpf > 0) {
    // Burst (02/09): o plano chega em frames e o subclipe fecha em EXATAMENTE
    // dur_f frames da sequencia, em ticks. Em segundos arredondados, 4 frames
    // viravam ora 4, ora 5 a 23,976 fps.
    var inicioTicks = Math.round(inicio * TICKS_POR_S);
    fim = inicio + (durF * tpf) / TICKS_POR_S;
    t0.ticks = String(inicioTicks);
    t1.ticks = String(inicioTicks + Math.round(durF * tpf));
  } else {
    if (!(fim > inicio + 0.0005)) { return null; }
    t0.seconds = inicio; t1.seconds = fim;
  }
  // O `out` do take e ignorado (ancora no `in`); o unico limite e o fim do
  // arquivo. Se a midia acabar antes, encurta e AVISA — nunca estica velocidade.
  var fimMidia = _editarFimMidia(master);
  if (fimMidia > 0 && fim > fimMidia + 0.0005) {
    if (!(fimMidia > inicio + 0.0005)) { return null; }
    t1 = new Time(); t1.seconds = fimMidia;
    it._curto = true;
  }
  var base = "take";
  try {
    base = String(it.path || master.name || "take").replace(/\\/g, "/").split("/").pop()
      .replace(/\.[^.]+$/, "");
  } catch (eN) {}
  var nome = base + " ▸ DECUPA.VIDEO VIDEO " + (indice + 1) + " " + (new Date()).getTime();
  var sub = null;
  try { sub = master.createSubClip(nome, t0, t1, 0, 1, 0); } catch (eSC) { sub = null; }
  if (!sub || sub === master) {
    _editarDescartarSubclipVideo(sub, master);
    return null;
  }
  return sub;
}

/* O subclipe cai pra baixo na grade de quadros da FONTE: um slot de 1,0 s virava 23
   quadros e sobrava 1 quadro preto antes do proximo. Mede e completa so ele. */
function _editarFecharUltimoQuadro(track, clipe, pos, it, tpf) {
  var q = tpf > 0 ? tpf / TICKS_POR_S : NaN;
  if (!clipe || !(q > 0) || it._curto || _num(it.dur_f) > 0) { return; }
  var alvo = Math.round((pos + _num(it.out) - _num(it["in"])) / q) * q;
  var fim = clipe.end.seconds, falta = alvo - fim;
  if (falta < q * 0.5 || falta > q * 1.6) { return; }
  for (var i = 0; i < track.clips.numItems; i++) {
    var ini = track.clips[i].start.seconds;
    if (ini > fim - q * 0.5 && ini < alvo - q * 0.5) { return; }
  }
  var tFim = new Time(), tSaida = new Time();
  tFim.seconds = alvo; tSaida.seconds = clipe.outPoint.seconds + falta;
  clipe.end = tFim; clipe.outPoint = tSaida;
}

function _editarConfirmarPlantioVideo(track, sub, pos) {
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
      var delta = Math.abs(_num(cl.start && cl.start.seconds) - pos);
      if (delta < menor) { menor = delta; melhor = cl; }
    }
  } catch (e) {}
  return melhor && menor <= 0.05 ? melhor : null;
}

/* Identidade idempotente da fala: o mesmo run no mesmo ponto da mesma
   timeline recebe sempre a mesma marca. O id vem de fala.js::planoInsercao;
   o fallback mantém compatibilidade com planos antigos sem id. */
function _editarFalaMarca(it) {
  var bruto = String((it && it.id) || "");
  if (!bruto) {
    bruto = String((it && it.path) || "") + "|" + String((it && it["in"]) || 0) +
      "|" + String((it && it.out) || 0) + "|" + String((it && it.midia) || "video");
  }
  bruto += "|t=" + String(_num(it && it.t));
  var hash = 5381, i;
  for (i = 0; i < bruto.length; i++) { hash = (hash * 33 + bruto.charCodeAt(i)) % 2147483647; }
  var legivel = bruto.replace(/[^A-Za-z0-9_.-]+/g, "_");
  if (legivel.length > 72) { legivel = legivel.slice(legivel.length - 72); }
  return "[DECUPA-FALA:" + legivel + ":" + hash.toString(36) + "]";
}

/* Prefixo da marca que identifica o TRECHO (id), sem o `t` do envio nem o
   sufixo V/A do nome: reenviar o mesmo trecho em outro playhead ou com o nome
   da versão anterior («…_run0_t_10.85:hash») continua sendo «já está lá». */
function _editarFalaMarcaPrefixo(it) {
  var bruto = String((it && it.id) || "");
  if (!bruto) {
    bruto = String((it && it.path) || "") + "|" + String((it && it["in"]) || 0) +
      "|" + String((it && it.out) || 0) + "|" + String((it && it.midia) || "video");
  }
  var legivel = (bruto + "|t=").replace(/[^A-Za-z0-9_.-]+/g, "_");
  if (legivel.length > 72) { legivel = legivel.slice(legivel.length - 72); }
  return "[DECUPA-FALA:" + legivel;
}
function _editarFalaMarcadaNaTrack(track, it) {
  if (!track || !track.clips) { return null; }
  var prefixo = _editarFalaMarcaPrefixo(it), marca = _editarFalaMarca(it);
  try {
    for (var i = 0; i < track.clips.numItems; i++) {
      var cl = track.clips[i], nome = "";
      try { nome = String(cl.projectItem && cl.projectItem.name || ""); } catch (eN) {}
      if (nome.indexOf(marca) >= 0 || nome.indexOf(prefixo) >= 0) { return cl; }
    }
  } catch (e) {}
  return null;
}

/* O host pode entregar uma fotografia atrasada da coleção logo depois do
   insertClip (foi o falso negativo vivo do R2-02). Duas leituras por identidade
   confirmam a timeline sem inferir sucesso por diferença de numItems. */
function _editarConfirmarPlantioFala(track, sub, pos) {
  return _editarConfirmarPlantioVideo(track, sub, pos) ||
    _editarConfirmarPlantioVideo(track, sub, pos);
}

function _editarFalaFalhou(resposta, it, motivo) {
  resposta.falharam++;
  resposta.falhas.push({ id: String((it && it.id) || ""), motivo: motivo });
}

/* json = [{t, path, in, out, trackHint?}] — insere em track ACIMA (nada é sobrescrito
   nas tracks de baixo). Cada take vira subclipe takeVideo=1/takeAudio=0 antes
   da primeira mutacao da timeline. */
function editarInserirClipes(jsonStr, sequenceID) {
  var seq = _editarSeqPorId(sequenceID);
  if (!seq) { return "ERRO a timeline mudou — rode de novo com ela aberta"; }
  var itens = _parse(jsonStr);
  if (!(itens instanceof Array) || !itens.length) { return "ERRO nada pra inserir"; }
  var undoAntes = _editarUndoIndice();
  if (!(undoAntes >= 0)) {
    return "ERRO o Premiere não abriu o histórico de Desfazer; nada foi inserido";
  }
  var ok = 0, fail = 0, curtos = 0, semArquivo = [];
  // ticks por frame da sequencia: posicao e duracao saem daqui quando o plano
  // traz frames (Burst). 0 = desconhecido, cai no caminho em segundos.
  var tpf = 0;
  try { tpf = Number(seq.timebase); } catch (eTb) { tpf = 0; }
  if (!(tpf > 0)) { tpf = 0; }
  var sessaoMidia = midiaCriarSessao(), preparados = [];
  for (var i = 0; i < itens.length; i++) {
    var it = itens[i];
    var pit = _acharOuImportar(it.path, sessaoMidia);
    if (!pit) {
      fail++;
      try { semArquivo.push(String(it.path || "").replace(/\\/g, "/").split("/").pop()); } catch (eN) {}
      continue;
    }
    var sub = _editarCriarSubclipVideo(pit, it, i, tpf);
    if (!sub) {
      var rollbackPreparo = _editarRollbackInsercao(preparados, undoAntes);
      return "ERRO não consegui criar um clipe só de vídeo; " +
        (rollbackPreparo.desfez && !rollbackPreparo.residuos ?
          "timeline e itens técnicos preservados" : "não consegui limpar toda a tentativa");
    }
    preparados.push({ it: it, master: pit, sub: sub });
  }
  var extra = semArquivo.length ?
    " · " + semArquivo.length + " sem arquivo no projeto (" + semArquivo.slice(0, 3).join(", ") +
    (semArquivo.length > 3 ? "…" : "") + ")" : "";
  if (!preparados.length) {
    return "ERRO nada inserido" + (extra || (fail ? " (" + fail + " falharam)" : ""));
  }
  var vt = _trackAcima(seq);
  // marcador SEM_TRACK: o painel troca por uma AÇÃO ("criar faixa e continuar")
  // em vez de um beco sem saída (decisão do editor 2026-07-10).
  if (vt < 0) {
    _editarRollbackInsercao(preparados, undoAntes);
    return "ERRO SEM_TRACK sem faixa de vídeo livre acima";
  }
  var track = seq.videoTracks[vt];
  for (var p = 0; p < preparados.length; p++) {
    var prep = preparados[p];
    var pos = _num(prep.it.t);
    var posTicks = (tpf > 0 && prep.it.t_f !== undefined && prep.it.t_f !== null) ?
      Math.round(_num(prep.it.t_f) * tpf) : -1;
    try {
      if (posTicks >= 0) {
        // Burst: posicao em ticks do frame. Em segundos, um valor 1 tick antes
        // da borda joga o clipe pro frame anterior.
        var tp = new Time(); tp.ticks = String(posTicks);
        track.overwriteClip(prep.sub, tp);
      } else {
        try { track.overwriteClip(prep.sub, pos); }
        catch (eO) { var tt = new Time(); tt.seconds = pos; track.overwriteClip(prep.sub, tt); }
      }
      var plantado = _editarConfirmarPlantioVideo(track, prep.sub, pos);
      if (plantado) {
        ok++; if (prep.it._curto) { curtos++; }
        try { _editarFecharUltimoQuadro(track, plantado, pos, prep.it, tpf); } catch (eQ) {}
      }
      else { fail++; }
    } catch (e) { fail++; }
  }
  if (!ok) {
    var rollbackFalha = _editarRollbackInsercao(preparados, undoAntes);
    return "ERRO nada inserido" + (extra || (fail ? " (" + fail + " falharam)" : "")) +
      (rollbackFalha.desfez && !rollbackFalha.residuos ?
        " · limpei a tentativa inteira" : " · a limpeza não ficou completa");
  }
  var undoDepois = _editarUndoIndice();
  if (!(undoDepois > undoAntes)) {
    return "ERRO inseri " + ok + " corte(s), mas o Premiere não registrou o Desfazer; confira a timeline";
  }
  var texto = ok + " inseridos" + (fail ? " · " + fail + " falharam" : "") + extra +
    (curtos ? " · " + curtos + " encurtado(s): a mídia acabou antes da duração pedida" : "") +
    " · faixa V" + (vt + 1);
  var criados = _editarReciboPreparadosVideo(preparados);
  return "OK " + _json({ texto: texto, planejados: itens.length, inseridos: ok,
    falharam: fail, curtos: curtos, semArquivo: semArquivo.length, pulados: 0, faixa: vt + 1,
    undo: { schema: 1, tipo: "insercao-video", sequenceID: String(seq.sequenceID || ""),
      antes: undoAntes, depois: undoDepois,
      limite: Math.min(200, Math.max(4, undoDepois - undoAntes + 2)), criados: criados } });
}

/* Um clique do botão "Desfazer tudo" do painel. Só age se o histórico ainda
   estiver exatamente no fim da operação; qualquer gesto posterior faz a porta
   recusar sem desfazer trabalho alheio. Depois de voltar ao índice anterior,
   remove os subclipes que createSubClip largou no root. */
function editarDesfazerOperacao(reciboJson) {
  var recibo = _parse(reciboJson);
  if (!recibo || String(recibo.tipo || "") !== "insercao-video") {
    return "ERRO recibo de Desfazer inválido; nada foi alterado";
  }
  var seq = null;
  try { seq = app.project.activeSequence; } catch (eS) {}
  if (!seq || String(seq.sequenceID || "") !== String(recibo.sequenceID || "")) {
    return "ERRO a timeline mudou; nada foi desfeito";
  }
  var antes = Number(recibo.antes), depois = Number(recibo.depois);
  var atual = _editarUndoIndice();
  if (!(antes >= 0) || !(depois > antes) || atual !== depois) {
    return "ERRO o histórico mudou depois da operação; nada foi desfeito";
  }
  var passos = depois - antes;
  if (!_editarDesfazerAteIndice(antes,
      Math.min(200, Math.max(passos + 2, Number(recibo.limite) || 0)))) {
    return "ERRO o Premiere não voltou ao ponto anterior; pare e confira a timeline";
  }
  var limpeza = _editarLimparCriadosVideo(recibo.criados || []);
  if (limpeza.residuos) {
    return "ERRO a timeline voltou, mas sobraram " + limpeza.residuos + " item(ns) técnico(s) no projeto";
  }
  return "OK " + _json({ passos: passos, removidos: limpeza.removidos, residuos: 0 });
}

/* json = [{t, path, in, out, track}] — insere NO PRÓPRIO BURACO, na track dada
   (revisão 11/jul: "eu queria que ele preenchesse no proprio buraco" — vão
   vazio não vai mais pra track de cima). Defesa da regra sagrada: se o espaço
   NÃO estiver vazio na track, PULA o item (nada é sobrescrito, nunca). */
function editarInserirClipesNaTrack(jsonStr, sequenceID) {
  var seq = _editarSeqPorId(sequenceID);
  if (!seq) { return "ERRO a timeline mudou — rode de novo com ela aberta"; }
  var itens = _parse(jsonStr);
  if (!(itens instanceof Array) || !itens.length) { return "ERRO nada pra inserir"; }
  var ok = 0, fail = 0, pulados = 0, semArquivo = [];
  var sessaoMidia = midiaCriarSessao();
  var ocupacao = _indexarOcupacaoVideo(seq);
  var preparados = [];
  for (var i = 0; i < itens.length; i++) {
    var it = itens[i];
    var vt = Math.max(0, Math.round(_num(it.track)));
    if (vt >= seq.videoTracks.numTracks) { fail++; continue; }
    var track = seq.videoTracks[vt];
    var t0 = _num(it.t);
    var t1 = t0 + Math.max(0, _num(it.out) - _num(it["in"]));
    // trava: o espaço precisa estar VAZIO (o motor só manda buraco; isto blinda)
    var livre = _intervaloVideoLivre(ocupacao, vt, t0, t1);
    if (!livre) { pulados++; continue; }
    var pit = _acharOuImportar(it.path, sessaoMidia);
    if (!pit) {
      fail++;
      try { semArquivo.push(String(it.path || "").replace(/\\/g, "/").split("/").pop()); } catch (eN) {}
      continue;
    }
    var sub = _editarCriarSubclipVideo(pit, it, i);
    if (!sub) {
      _editarDescartarPreparadosVideo(preparados);
      return "ERRO não consegui criar um clipe só de vídeo; timeline preservada";
    }
    preparados.push({ it: it, master: pit, sub: sub, track: track, pos: t0 });
    _registrarOcupacaoVideo(ocupacao, vt, t0, t1);
  }
  for (var p = 0; p < preparados.length; p++) {
    var prep = preparados[p];
    try {
      try { prep.track.overwriteClip(prep.sub, prep.pos); }
      catch (eO) { var tt = new Time(); tt.seconds = prep.pos; prep.track.overwriteClip(prep.sub, tt); }
      var plantadoNoVao = _editarConfirmarPlantioVideo(prep.track, prep.sub, prep.pos);
      if (plantadoNoVao) {
        ok++;
        try { _editarFecharUltimoQuadro(prep.track, plantadoNoVao, prep.pos, prep.it, Number(seq.timebase)); } catch (eQ) {}
      }
      else { fail++; }
    } catch (e) { fail++; }
  }
  var extra = semArquivo.length ?
    " · " + semArquivo.length + " sem arquivo no projeto (" + semArquivo.slice(0, 3).join(", ") +
    (semArquivo.length > 3 ? "…" : "") + ")" : "";
  if (!ok) {
    return "ERRO nada inserido" + (pulados ? " · " + pulados + " espaço(s) não estavam vazios" : "") +
      (fail ? " (" + fail + " falharam)" : "") + extra;
  }
  return "OK " + ok + " inseridos no próprio buraco" +
    (pulados ? " · " + pulados + " pulados (espaço ocupado)" : "") +
    (fail ? " · " + fail + " falharam" : "") + extra;
}

/* ---------------- FALAS: plantio sem ripple, em trilhas livres ------------------
   Regra do dono (26/08): «a fala que entrar entra em tracks de áudio e vídeo
   LIVRES, e nunca cortando o que já estava lá antes». Nada de insertClip
   (ripple partia a música da ST em 3). Cada bloco vai para a PRIMEIRA trilha
   de vídeo e a PRIMEIRA de áudio livres no intervalo [t, t+dur]; sem trilha
   livre, cria uma (QE addTracks). Vídeo e áudio entram como subclipes
   SEPARADOS (só assim a API deixa escolher a trilha de áudio), alinhados no
   mesmo início e com o mesmo in/out, e o script os vincula (linkSelection)
   quando o host oferece. Blocos consecutivos colam: o próximo começa no fim
   REAL do anterior (quantizado a frame pelo Premiere), não na conta do painel.
   Metade que falhar é removida na hora; ao reenviar, bloco que ficou só com
   uma faixa é COMPLETADO (consertado), nunca recusado para sempre. */
var TICKS_POR_S_ED = 254016000000;
function _edFpsDaSeq(seq) {
  var fps = 0;
  try { var tk = parseFloat(seq.getSettings().videoFrameRate.ticks); if (tk > 0) { fps = TICKS_POR_S_ED / tk; } } catch (eF) {}
  if (!(fps > 0)) { try { var tb = parseFloat(seq.timebase); if (tb > 0) { fps = TICKS_POR_S_ED / tb; } } catch (eT) {} }
  return fps > 0 ? fps : 25;
}
function _edAlinharFrame(pos, fps) {
  if (!(fps > 0)) { return pos; }
  return Math.round(pos * fps) / fps;
}
function _edOcupacao(tracks) {
  var out = {}, t, c, arr, clips;
  for (t = 0; t < tracks.numTracks; t++) {
    arr = []; clips = tracks[t].clips;
    for (c = 0; c < clips.numItems; c++) {
      try { arr.push({ inicio: clips[c].start.seconds, fim: clips[c].end.seconds }); } catch (e) {}
    }
    out[t] = arr;
  }
  return out;
}
function _edTrilhaBloqueada(track) {
  try { return !!track.isLocked(); } catch (e) { return false; }
}
/* 1ª trilha LIVRE em [ini, fim] (folga de 20 ms, como _intervaloVideoLivre);
   nenhuma livre → cria uma no topo e devolve o índice novo; -1 se não deu. */
function _edTrilhaLivre(seq, tracks, ocup, ini, fim, tipo) {
  var t;
  for (t = 0; t < tracks.numTracks; t++) {
    if (_edTrilhaBloqueada(tracks[t])) { continue; }
    if (_intervaloVideoLivre(ocup, t, ini, fim)) { return t; }
  }
  var antes = tracks.numTracks, criou = false;
  if (tipo === "audio") { criou = _criarTrackAudio(seq); }
  else { criou = _criarTrackVideo(seq); }
  if (criou && tracks.numTracks > antes) {
    ocup[tracks.numTracks - 1] = [];
    return tracks.numTracks - 1;
  }
  return -1;
}
/* cria 1 faixa de áudio (estéreo) no fim — mesmo QE addTracks de _criarTrackVideo:
   addTracks(numV, vIndex, numA, aChannelType, aIndex, numSub, subChannelType, subIndex) */
function _criarTrackAudio(seq) {
  var anterior = null, mudou = false, ok = false;
  try {
    anterior = app.project.activeSequence;
    var anteriorID = "", alvoID = "";
    try { anteriorID = anterior ? String(anterior.sequenceID || "") : ""; } catch (eA) {}
    try { alvoID = String(seq.sequenceID || ""); } catch (eS) {}
    if (!alvoID) { return false; }
    if (anteriorID !== alvoID) {
      try { app.project.openSequence(alvoID); } catch (eO) {}
      try { app.project.activeSequence = seq; } catch (eAt) {}
      mudou = true;
      var confereID = "";
      try { confereID = String((app.project.activeSequence && app.project.activeSequence.sequenceID) || ""); } catch (eC) {}
      if (confereID !== alvoID) {
        if (anterior) {
          try { app.project.openSequence(String(anterior.sequenceID)); } catch (eR0) {}
          try { app.project.activeSequence = anterior; } catch (eRA0) {}
        }
        return false;
      }
    }
    app.enableQE();
    var qs = qe.project.getActiveSequence();
    qs.addTracks(0, 0, 1, 1, seq.audioTracks.numTracks, 0, 1, 0);
    ok = true;
  } catch (e) {}
  if (mudou && anterior) {
    try { app.project.openSequence(String(anterior.sequenceID)); } catch (eR) {}
    try { app.project.activeSequence = anterior; } catch (eRA) {}
  }
  return ok;
}
function _edDescartarPrep(prep) {
  if (!prep) { return; }
  if (prep.subV) { _editarDescartarSubclipVideo(prep.subV, prep.pit); prep.subV = null; }
  if (prep.subA) { _editarDescartarSubclipVideo(prep.subA, prep.pit); prep.subA = null; }
}
function _edDescartarPreps(preps) {
  for (var k = 0; k < (preps || []).length; k++) { _edDescartarPrep(preps[k]); }
}
function _edMarcadaEmTrilhas(tracks, it) {
  var t, cl;
  if (!tracks) { return null; }
  for (t = 0; t < tracks.numTracks; t++) {
    cl = _editarFalaMarcadaNaTrack(tracks[t], it);
    if (cl) { return { clipe: cl, trilha: t }; }
  }
  return null;
}
function _edSegundos(v, padrao) {
  var n = _num(v && v.seconds !== undefined ? v.seconds : v);
  return isFinite(n) ? n : padrao;
}
function _edSobrescrever(track, sub, pos) {
  try { track.overwriteClip(sub, pos); }
  catch (eO) { var tt = new Time(); tt.seconds = pos; track.overwriteClip(sub, tt); }
  // leitura dupla: a coleção do host pode chegar atrasada (falso negativo R2-02)
  return _editarConfirmarPlantioFala(track, sub, pos);
}
function _edRemoverClipe(cl) {
  if (!cl) { return true; }
  try { cl.remove(0, 0); return true; } catch (e0) {}
  try { cl.remove(false, false); return true; } catch (e1) {}
  return false;
}
/* vincula os dois TrackItems do bloco (Sequence.linkSelection, PP 2020+);
   sem a API, os clipes ficam alinhados mas soltos — a resposta diz. */
function _edVincular(seq, clipV, clipA) {
  if (!clipV || !clipA) { return false; }
  if (typeof seq.linkSelection !== "function") { return false; }
  var t, c, tracks, i;
  try {
    for (i = 0; i < 2; i++) {
      tracks = i === 0 ? seq.videoTracks : seq.audioTracks;
      for (t = 0; t < tracks.numTracks; t++) {
        for (c = 0; c < tracks[t].clips.numItems; c++) {
          try { tracks[t].clips[c].setSelected(0, 1); } catch (eD) {}
        }
      }
    }
    clipV.setSelected(1, 1); clipA.setSelected(1, 1);
    seq.linkSelection();
    try { clipV.setSelected(0, 1); clipA.setSelected(0, 1); } catch (eU) {}
    return true;
  } catch (e) { return false; }
}
var _edSeqSub = 0;   // sufixo único por subclipe: dois no mesmo milissegundo não colidem
function _edFmtS(v) { return String(Math.round(_num(v) * 1000) / 1000).replace(".", ","); }
function _edDescItem(pit) {
  var nome = "", proxy = "", caminho = "";
  try { nome = String(pit.name || ""); } catch (eN) {}
  try { if (typeof pit.hasProxy === "function" && pit.hasProxy()) { proxy = " com proxy"; } } catch (eP) {}
  try { caminho = String(pit.getMediaPath ? pit.getMediaPath() : ""); } catch (eC) { caminho = ""; }
  return "«" + nome + "»" + proxy + (caminho ? " · caminho «" + caminho + "»" : "");
}
/* Guarda o subclipe fora da raiz (DECUPAGEM/FALAS (auto)). É arrumação:
   se a bin ou o moveBin falharem, o bloco continua valendo — um item a
   mais na raiz é cosmético; uma fala que não entra na sequência não é. */
function _edGuardarSubclipeFala(item) {
  if (typeof _midiaBin !== "function") { return true; }
  var bin = null;
  try { bin = _midiaBin("DECUPAGEM/FALAS (auto)"); } catch (eB) { bin = null; }
  if (!bin || typeof item.moveBin !== "function") { return false; }
  try { item.moveBin(bin); } catch (eM) { return false; }
  return true;
}
/* Um subclipe (V = 0,1,0 · A = 0,0,1). diag.motivo recebe o PORQUÊ quando
   falha: lado, in→out, modo, item, e o texto da exceção que o host lançou. */
function _edSubclipeFala(pit, it, indice, lado, diag) {
  diag = diag || {};
  var inicio = _num(it["in"]), fim = _num(it.out);
  var t0 = new Time(); t0.seconds = inicio;
  var t1 = new Time(); t1.seconds = fim;
  var base = String(it.path || pit.name || "fala").replace(/\\/g, "/").split("/").pop().replace(/\.[^.]+$/, "");
  var nome = base + " ▸ FALA " + (indice + 1) + " " + _editarFalaMarca(it) + " " + lado + " " +
    (new Date()).getTime() + "-" + (++_edSeqSub);
  var modo = lado === "A" ? "0,0,1" : "0,1,0", sub = null, erro = "";
  try {
    if (lado === "A") { sub = pit.createSubClip(nome, t0, t1, 0, 0, 1); }
    else { sub = pit.createSubClip(nome, t0, t1, 0, 1, 0); }
  } catch (eSC) { erro = String((eSC && eSC.message) || eSC); diag.lancou = true; sub = null; }
  var cabeca = "subclipe de " + (lado === "A" ? "áudio" : "vídeo") + " (in " + _edFmtS(inicio) + " → out " +
    _edFmtS(fim) + ", modo " + modo + ", item " + _edDescItem(pit) + ")";
  if (!sub) { diag.motivo = cabeca + (erro ? " lançou: " + erro : " devolveu vazio"); return null; }
  if (sub === pit) { diag.motivo = cabeca + " devolveu o próprio item"; return null; }
  _edGuardarSubclipeFala(sub);   // arrumação: falhar aqui não recusa o bloco
  diag.motivo = "";
  return sub;
}
/* Prepara os subclipes do bloco LOGO depois de resolver a mídia. O item é
   guardado: vídeo e áudio, inclusive retries, saem do MESMO master. Item
   recém-importado pode ainda não estar pronto: espera e tenta nele de novo. */
var _ED_ESPERAS_MS = [250, 500, 1000, 2000, 2500];   // ~6 s: item recém-importado (áudio ainda conformando)
function _edPrepararBloco(it, indice, sessaoMidia, pit, ladosPedidos) {
  var soAudio = String(it.midia || "") === "audio", prep = { pit: pit, subV: null, subA: null, motivo: "" };
  var lados = ladosPedidos || (soAudio ? ["A"] : ["V", "A"]), candidatos = [pit], caminhos = [];
  if (_editarUltimaMidia && _editarUltimaMidia.item === pit && _editarUltimaMidia.candidatos &&
      _editarUltimaMidia.candidatos.length) { candidatos = _editarUltimaMidia.candidatos; }
  var ci, l, lado, tentativa, diag = { motivo: "" }, sub, esperou = 0, falhou = false;
  for (ci = 0; ci < candidatos.length; ci++) {
    prep.pit = candidatos[ci]; prep.subV = null; prep.subA = null; falhou = false;
    try { caminhos.push(String(prep.pit.getMediaPath ? prep.pit.getMediaPath() : "")); } catch (eC) { caminhos.push(""); }
    for (l = 0; l < lados.length; l++) {
      lado = lados[l]; sub = null; diag = { motivo: "", lancou: false }; esperou = 0;
      for (tentativa = 0; tentativa <= _ED_ESPERAS_MS.length && !sub; tentativa++) {
        if (tentativa > 0) {
          try { $.sleep(_ED_ESPERAS_MS[tentativa - 1]); } catch (eS) {}
          esperou += _ED_ESPERAS_MS[tentativa - 1];
        }
        sub = _edSubclipeFala(prep.pit, it, indice, lado, diag);
        if (!sub && diag.lancou && ci < candidatos.length - 1) { break; }
      }
      if (!sub) { falhou = true; break; }
      if (lado === "A") { prep.subA = sub; } else { prep.subV = sub; }
    }
    if (!falhou) { return prep; }
    if (prep.subV) { _editarDescartarSubclipVideo(prep.subV, prep.pit); prep.subV = null; }
    if (prep.subA) { _editarDescartarSubclipVideo(prep.subA, prep.pit); prep.subA = null; }
  }
  var lista = "";
  for (ci = 0; ci < caminhos.length; ci++) { lista += (ci ? " | " : "") + "«" + caminhos[ci] + "»"; }
  prep.motivo = "não consegui preparar o " + diag.motivo + " do bloco " + (indice + 1) + " — " + tentativa +
    " tentativas em " + _edFmtS(esperou / 1000) + " s · tentei " + caminhos.length +
    (caminhos.length === 1 ? " candidato: " : " candidatos: ") + lista;
  return prep;
}

/* json = [{id, t, path, in, out, midia, texto}] — planta blocos de FALA na
   sequência de trabalho SEM ripple e SEM cortar nada (ver o bloco acima).
   O 1.º bloco entra no playhead fotografado pelo painel (it.t); os seguintes
   colam no fim real do anterior.
   Resposta: {schema:1, total, inseridos, jaInseridos, falharam, falhas[],
   consertados, vinculados, trilhas:[{id, v, a, t, fim, vinculado}]}. */
function editarInserirFalas(jsonStr, sequenceID) {
  var seq = _editarSeqPorId(sequenceID);
  if (!seq) { return "ERRO a timeline mudou — escolha os blocos de novo"; }
  // FALAS (26/08, modelo consolidado §1.1): decupagem é acervo, nunca bancada
  var recusaDec = _edRecusaDecupagem(seq);
  if (recusaDec) { return recusaDec; }
  var itens = _parse(jsonStr);
  if (!(itens instanceof Array) || !itens.length) { return "ERRO nenhum bloco escolhido"; }
  if (!seq.audioTracks || !seq.videoTracks) { return "ERRO esta timeline não tem trilhas; nada foi inserido"; }

  var resposta = { schema: 1, total: itens.length, inseridos: 0, jaInseridos: 0, falharam: 0,
    falhas: [], consertados: 0, vinculados: 0, trilhas: [] };
  var sessaoMidia = midiaCriarSessao(), preps = [], i, it, inicio, fim;
  // fase 1: toda mídia resolvida e os subclipes preparados ANTES de tocar a
  // timeline (ERRO de mídia aqui = nada plantado; subclipe que não sai = falha
  // explicada só daquele bloco)
  for (i = 0; i < itens.length; i++) {
    it = itens[i]; inicio = _num(it["in"]); fim = _num(it.out);
    if (!(fim > inicio + 0.0005) || !isFinite(_num(it.t))) {
      _edDescartarPreps(preps);
      return "ERRO um bloco tem duração inválida; nada foi inserido";
    }
    // bloco que JÁ está inteiro na timeline (marca do trecho em qualquer trilha)
    // não resolve mídia nem cria subclipe; metade presente prepara só o lado que falta
    var soAudio0 = String(it.midia || "") === "audio";
    var vEx0 = soAudio0 ? null : _edMarcadaEmTrilhas(seq.videoTracks, it), aEx0 = _edMarcadaEmTrilhas(seq.audioTracks, it);
    if ((soAudio0 && aEx0) || (!soAudio0 && vEx0 && aEx0)) { preps.push({ pit: null, subV: null, subA: null, motivo: "", ja: true }); continue; }
    var pit = _edAcharOuImportarFala(it.path, sessaoMidia);
    if (!pit) {
      _edDescartarPreps(preps);
      var conferido = _editarUltimaMidia && _editarUltimaMidia.final ?
        _editarUltimaMidia.final : String(it.path || "a mídia");
      if (_editarUltimaMidia && _editarUltimaMidia.existe) {
        return "ERRO o arquivo existe, mas o Premiere não conseguiu importar a mídia · caminho conferido: " +
          conferido + " · importe no painel Projeto ou use Localizar arquivo; nada foi inserido";
      }
      return "ERRO mídia não encontrada · caminho conferido: " + conferido +
        " · use Localizar arquivo; nada foi inserido";
    }
    preps.push(_edPrepararBloco(it, i, sessaoMidia, pit,
      (!soAudio0 && vEx0) ? ["A"] : ((!soAudio0 && aEx0) ? ["V"] : null)));
  }

  // fase 2: plantio, bloco a bloco, colando no fim real do anterior
  var fps = _edFpsDaSeq(seq);
  var ocupV = _edOcupacao(seq.videoTracks), ocupA = _edOcupacao(seq.audioTracks);
  var cursor = null;
  for (i = 0; i < itens.length; i++) {
    it = itens[i]; inicio = _num(it["in"]); fim = _num(it.out);
    var soAudio = String(it.midia || "") === "audio", dur = fim - inicio;
    var vEx = soAudio ? null : _edMarcadaEmTrilhas(seq.videoTracks, it);
    var aEx = _edMarcadaEmTrilhas(seq.audioTracks, it);
    var clipV = null, clipA = null, iv = -1, ia = -1, pos, prep = preps[i];
    if ((soAudio && aEx) || (!soAudio && vEx && aEx)) {
      _edDescartarPrep(prep);
      resposta.jaInseridos++;
      cursor = _edSegundos(aEx.clipe.end, cursor);
      continue;
    }
    if (prep.motivo) {
      _editarFalaFalhou(resposta, it, prep.motivo);
      continue;
    }
    // metade que ficou de outra vez: COMPLETAR a faixa que falta, no mesmo início
    if (!soAudio && (vEx || aEx)) {
      var meio = vEx || aEx, lado = vEx ? "A" : "V";
      pos = _edSegundos(meio.clipe.start, _num(it.t));
      var fimMeio = _edSegundos(meio.clipe.end, pos + dur);
      var subC = lado === "A" ? prep.subA : prep.subV;
      if (lado === "A") { _editarDescartarSubclipVideo(prep.subV, prep.pit); prep.subV = null; }
      else { _editarDescartarSubclipVideo(prep.subA, prep.pit); prep.subA = null; }
      var trilhasC = lado === "A" ? seq.audioTracks : seq.videoTracks;
      var ocupC = lado === "A" ? ocupA : ocupV;
      var ic = subC ? _edTrilhaLivre(seq, trilhasC, ocupC, pos, fimMeio, lado === "A" ? "audio" : "video") : -1;
      var clipC = ic >= 0 ? _edSobrescrever(trilhasC[ic], subC, pos) : null;
      if (clipC) {
        _registrarOcupacaoVideo(ocupC, ic, _edSegundos(clipC.start, pos), _edSegundos(clipC.end, fimMeio));
        resposta.inseridos++; resposta.consertados++;
        var vinc = _edVincular(seq, lado === "A" ? meio.clipe : clipC, lado === "A" ? clipC : meio.clipe);
        if (vinc) { resposta.vinculados++; }
        resposta.trilhas.push({ id: String(it.id || ""), v: lado === "A" ? meio.trilha + 1 : ic + 1,
          a: lado === "A" ? ic + 1 : meio.trilha + 1, t: pos, fim: fimMeio, vinculado: vinc, consertado: true });
        cursor = fimMeio;
      } else {
        if (subC) { _editarDescartarSubclipVideo(subC, prep.pit); }
        _editarFalaFalhou(resposta, it, "o bloco já está em " + (vEx ? "V" + (vEx.trilha + 1) : "A" + (aEx.trilha + 1)) +
          " mas não consegui completar a outra faixa sem cortar o que já estava lá");
        cursor = fimMeio;
      }
      continue;
    }
    pos = _edAlinharFrame(cursor === null ? _num(it.t) : cursor, fps);
    var fimPos = pos + dur;
    iv = soAudio ? -1 : _edTrilhaLivre(seq, seq.videoTracks, ocupV, pos, fimPos, "video");
    ia = _edTrilhaLivre(seq, seq.audioTracks, ocupA, pos, fimPos, "audio");
    if ((!soAudio && iv < 0) || ia < 0) {
      _edDescartarPrep(prep);
      _editarFalaFalhou(resposta, it, "não coube sem cortar o que já estava lá (nenhuma trilha " +
        ((!soAudio && iv < 0) ? "de vídeo" : "de áudio") + " livre e não consegui criar uma)");
      continue;
    }
    var subV = prep.subV, subA = prep.subA;
    if (!soAudio) {
      try { clipV = _edSobrescrever(seq.videoTracks[iv], subV, pos); } catch (eV) { clipV = null; }
      if (!clipV) {
        _edDescartarPrep(prep);
        _editarFalaFalhou(resposta, it, "V" + (iv + 1) + " não confirmou o vídeo; nada deste bloco ficou na timeline");
        continue;
      }
    }
    try { clipA = _edSobrescrever(seq.audioTracks[ia], subA, pos); } catch (eA2) { clipA = null; }
    if (!clipA) {
      // órfão: o vídeo que entrou sai na hora — nunca bloco pela metade
      var removeu = _edRemoverClipe(clipV);
      _editarDescartarSubclipVideo(subA, prep.pit);
      if (removeu) { _editarDescartarSubclipVideo(subV, prep.pit); }
      _editarFalaFalhou(resposta, it, "A" + (ia + 1) + " não confirmou o áudio; " +
        (soAudio ? "nada ficou na timeline" : (removeu ? "removi o vídeo para não deixar o bloco pela metade"
          : "o vídeo ficou em V" + (iv + 1) + " — remova à mão")));
      continue;
    }
    var vinculado = soAudio ? false : _edVincular(seq, clipV, clipA);
    if (vinculado) { resposta.vinculados++; }
    var realIni = _edSegundos(clipA.start, pos), realFim = _edSegundos(clipA.end, fimPos);
    if (clipV) { realFim = Math.max(realFim, _edSegundos(clipV.end, realFim)); }
    if (clipV) { _registrarOcupacaoVideo(ocupV, iv, realIni, realFim); }
    _registrarOcupacaoVideo(ocupA, ia, realIni, realFim);
    resposta.inseridos++;
    resposta.trilhas.push({ id: String(it.id || ""), v: soAudio ? 0 : iv + 1, a: ia + 1, t: realIni, fim: realFim, vinculado: vinculado });
    cursor = realFim;
  }
  return "OK " + _json(resposta);
}

/* ---------------- ÁUDIO: keyframes de Volume / ganho / desabilitar / EQ ------- */

// SPIKE: fórmula do "Level" (componente Volume) do Premiere.
// O Level é normalizado 0..1 com +15 dB no topo (1.0) e ganho unitário (0 dB) em
// 10^(-15/20) ≈ 0,1778. Conversão adotada pela comunidade de scripting do PPro:
//   valor = 10^((dB-15)/20)   e   dB = 20*log10(valor)+15
// PRECISA confirmar no host (sem Premiere local). Centralizado aqui pra troca fácil.
function _dbParaLevel(db) {
  var v = Math.pow(10, (db - 15) / 20);
  if (v < 0) { v = 0; } if (v > 1) { v = 1; }
  return v;
}

function _acharClipeAudio(seq, nodeId) {
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var nid = "";
      try { nid = cl.projectItem.nodeId || ""; } catch (e) {}
      if (nid && nid === nodeId) { return cl; }
    }
  }
  return null;
}

function _paramLevel(cl) {
  // acha o componente "Volume" e sua propriedade "Level".
  try {
    for (var i = 0; i < cl.components.numItems; i++) {
      var comp = cl.components[i];
      var dn = "";
      try { dn = comp.displayName; } catch (e) {}
      if (dn && dn.toLowerCase().indexOf("volume") >= 0 &&
          dn.toLowerCase().indexOf("canal") < 0 && dn.toLowerCase().indexOf("channel") < 0) {
        for (var p = 0; p < comp.properties.numItems; p++) {
          var pr = comp.properties[p];
          var pdn = "";
          try { pdn = pr.displayName; } catch (e2) {}
          // displayName é LOCALIZADO: "Level" (en), "Nível" (pt-BR), "Nivel" (es)…
          if (pdn && /level|n[ií]vel|niveau|pegel|livello/i.test(pdn)) { return pr; }
        }
        // fallback à prova de idioma: o componente Volume tem [Bypass, Level] —
        // o Bypass vem com displayName vazio no PPro 2026 pt-BR; pega o 2º.
        if (comp.properties.numItems >= 2) { return comp.properties[1]; }
      }
    }
  } catch (e3) {}
  return null;
}

/* json = {alvoNodeId, keyframes:[{t, db}]} — keyframes de volume no clipe da música.
   Assinatura do editor (poucos/longos/lineares) já vem calculada do Python. */
function editarAplicarKeyframesVolume(jsonStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var d = _parse(jsonStr);
  if (!d || !d.keyframes) { return "ERRO json inválido"; }
  var cl = _acharClipeAudio(seq, d.alvoNodeId);
  if (!cl) { return "ERRO clipe da música não encontrado (nodeId)"; }
  var lvl = _paramLevel(cl);
  if (!lvl) { return "ERRO componente Volume/Level não encontrado (SPIKE)"; }
  var n = 0;
  try {
    // SPIKE: addKey/setValueAtKey usam tempo do CLIPE (relativo) em segundos.
    lvl.setTimeVarying(true);
    var base = cl.start.seconds - cl.inPoint.seconds;   // seq -> clipe
    for (var i = 0; i < d.keyframes.length; i++) {
      var kf = d.keyframes[i];
      var tClip = _num(kf.t) - base;
      if (tClip < 0) { tClip = 0; }
      try {
        lvl.addKey(tClip);
        lvl.setValueAtKey(tClip, _dbParaLevel(_num(kf.db)), true);
        n++;
      } catch (eK) {}
    }
  } catch (e) { return "ERRO keyframes (SPIKE): " + e; }
  return "OK " + n + " keyframes de volume na música";
}

/* json = {ganhos:[{nodeId, db}]} — ganho ESTÁTICO por clipe (nivelar falas).
   Aplica no Level (constante), nativo do clipe. */
function editarAplicarGanho(jsonStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var d = _parse(jsonStr);
  if (!d || !(d.ganhos instanceof Array)) { return "ERRO json inválido"; }
  var ok = 0, fail = 0;
  for (var i = 0; i < d.ganhos.length; i++) {
    var g = d.ganhos[i];
    var cl = _acharClipeAudio(seq, g.nodeId);
    if (!cl) { fail++; continue; }
    var lvl = _paramLevel(cl);
    if (!lvl) { fail++; continue; }
    try {
      // SPIKE: ganho estático = Level constante (setValue). Ideal seria o "Audio
      // Gain" do clipe; via script o Level nativo é o caminho estável.
      try { lvl.setTimeVarying(false); } catch (eT) {}
      lvl.setValue(_dbParaLevel(_num(g.db)), true);
      ok++;
    } catch (e) { fail++; }
  }
  return "OK " + ok + " clipes nivelados" + (fail ? " · " + fail + " falharam" : "");
}

/* json = {cortes:[{nodeId, t_ini, t_fim}]} — Cut&Clean: apara vãos DESABILITANDO
   (nada é apagado). Razor via QE nos dois pontos e desabilita o miolo. */
function editarDesabilitarTrechos(jsonStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var d = _parse(jsonStr);
  if (!d || !(d.cortes instanceof Array)) { return "ERRO json inválido"; }
  var ok = 0, fail = 0;
  var temQE = false;
  try { app.enableQE(); temQE = !!qe; } catch (e) { temQE = false; }
  if (!temQE) { return "ERRO QE indisponível pro razor (SPIKE)"; }
  var qseq = qe.project.getActiveSequence();
  for (var i = 0; i < d.cortes.length; i++) {
    var ct = d.cortes[i];
    try {
      // SPIKE: razor QE + disabled. razor() aceita timecode string em algumas
      // versões; aqui usa segundos->ticks. Best-effort; miolo vira clipe desabilitado.
      var t1 = _num(ct.t_ini), t2 = _num(ct.t_fim);
      _razorEmTodasAudioQE(qseq, t1);
      _razorEmTodasAudioQE(qseq, t2);
      _desabilitarMioloAudio(seq, ct.nodeId, t1, t2);
      ok++;
    } catch (e2) { fail++; }
  }
  return "OK " + ok + " trechos aparados (desabilitados)" +
    (fail ? " · " + fail + " falharam (SPIKE)" : "");
}

function _razorEmTodasAudioQE(qseq, tSeg) {
  // SPIKE: percorre tracks de áudio do QE e corta no tempo. API do QE varia.
  try {
    var tc = _segParaTimecode(tSeg);
    for (var a = 0; a < qseq.numAudioTracks; a++) {
      var tr = qseq.getAudioTrackAt(a);
      try { tr.razor(tc); } catch (e) {}
    }
  } catch (e2) {}
}

function _desabilitarMioloAudio(seq, nodeId, t1, t2) {
  // desabilita clipes de áudio cujo início cai dentro de [t1, t2) e casam o nodeId.
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var st = cl.start.seconds, en = cl.end.seconds;
      var nid = ""; try { nid = cl.projectItem.nodeId || ""; } catch (e) {}
      if ((!nodeId || nid === nodeId) && st >= t1 - 0.02 && en <= t2 + 0.02) {
        try { cl.disabled = true; } catch (e2) {}
      }
    }
  }
}

function _fpsDaSeqAtiva() {
  // fps REAL da sequência ativa (24/23.976/30…) — timecode com fps errado corta
  // o razor no frame errado.
  try {
    var tb = Number(app.project.activeSequence.timebase);        // ticks por frame
    if (tb > 0) { return Math.round(254016000000 / tb); }
  } catch (e) {}
  return 30;
}

function _segParaTimecode(s) {
  // timecode HH:MM:SS:FF no fps da sequência (era 30 cravado — bug em 24fps).
  if (s < 0) { s = 0; }
  try {
    var seq = app.project.activeSequence;
    var settings = seq.getSettings();
    var tempo = new Time(); tempo.seconds = s;
    var display = seq.videoDisplayFormat;
    if (display === undefined || display === null) { display = settings.videoDisplayFormat; }
    return tempo.getFormatted(settings.videoFrameRate, display);
  } catch (eFormatted) {}
  var fps = _fpsDaSeqAtiva(), tot = Math.round(s * fps);
  var ff = tot % fps; tot = (tot - ff) / fps;
  var ss = tot % 60; tot = (tot - ss) / 60;
  var mm = tot % 60; var hh = (tot - mm) / 60;
  function z(x) { return (x < 10 ? "0" : "") + x; }
  return z(hh) + ":" + z(mm) + ":" + z(ss) + ":" + z(ff);
}

/* json = {alvoNodeIds:[...], preset} — EQ/voz nativo via QE addAudioEffect. */
function editarAplicarEQ(jsonStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var d = _parse(jsonStr);
  if (!d || !(d.alvoNodeIds instanceof Array)) { return "ERRO json inválido"; }
  // SPIKE: aplicar efeito de áudio via QE (addAudioEffect + getAudioEffectByName).
  var temQE = false;
  try { app.enableQE(); temQE = !!qe; } catch (e) { temQE = false; }
  if (!temQE) { return "ERRO QE indisponível pro efeito de áudio (SPIKE)"; }
  // nome do efeito é LOCALIZADO no QE — tenta as variantes conhecidas (en/pt/es).
  var nomesEfeito = ["Parametric Equalizer", "Equalizador paramétrico",
                     "EQ paramétrico", "Ecualizador paramétrico"];
  var efeito = null, nomeEfeito = "";
  for (var nE = 0; nE < nomesEfeito.length && !efeito; nE++) {
    try {
      efeito = qe.project.getAudioEffectByName(nomesEfeito[nE]);
      if (efeito) { nomeEfeito = nomesEfeito[nE]; }
    } catch (e2) { efeito = null; }
  }
  if (!efeito) {
    return "ERRO efeito de EQ não achado (tentei: " + nomesEfeito.join(" / ") + ") (SPIKE)";
  }
  var ok = 0, fail = 0;
  var qseq = qe.project.getActiveSequence();
  // mapeia nodeId -> aplica no clipe QE correspondente (best-effort pela posição).
  var alvos = {};
  for (var i = 0; i < d.alvoNodeIds.length; i++) { alvos[d.alvoNodeIds[i]] = true; }
  for (var t = 0; t < seq.audioTracks.numTracks; t++) {
    var tr = seq.audioTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var cl = tr.clips[c];
      var nid = ""; try { nid = cl.projectItem.nodeId || ""; } catch (eN) {}
      if (!alvos[nid]) { continue; }
      try {
        var qtr = qseq.getAudioTrackAt(t);
        var qcl = qtr.getItemAt(c);
        qcl.addAudioEffect(efeito);
        ok++;
      } catch (eA) { fail++; }
    }
  }
  return "OK EQ aplicado em " + ok + " clipe(s)" +
    (fail ? " · " + fail + " falharam (SPIKE)" : "");
}

/* ---------------- TEXTO: marcadores ---------------- */

/* Roteiro na timeline: marcadores de comentário com o texto.
   json = [{t, dur, texto, tipo}]. */
function _limparMarcadoresVibe(seq) {
  var apagar = [], m = null;
  try { m = seq.markers.getFirstMarker(); } catch (e0) { return 0; }
  while (m) {
    var nome = "", comentario = "";
    try { nome = String(m.name || ""); } catch (e1) {}
    try { comentario = String(m.comments || ""); } catch (e2) {}
    if (nome.indexOf("DECUPA.VIDEO ") === 0 || comentario.indexOf("DECUPA.VIDEO ") === 0) { apagar.push(m); }
    try { m = seq.markers.getNextMarker(m); } catch (e3) { m = null; }
  }
  for (var i = 0; i < apagar.length; i++) { try { seq.markers.deleteMarker(apagar[i]); } catch (e4) {} }
  return apagar.length;
}
function editarMarcadores(jsonStr) {
  var seq = _seqAtiva();
  if (!seq) { return "ERRO sem sequência ativa"; }
  var arr = _parse(jsonStr);
  if (!(arr instanceof Array)) { return "ERRO json inválido"; }
  _limparMarcadoresVibe(seq);
  var n = 0;
  for (var i = 0; i < arr.length; i++) {
    var e = arr[i];
      try {
        var m = seq.markers.createMarker(_num(e.t));
        var texto = String(e.texto || "");
        m.name = "DECUPA.VIDEO " + texto.substring(0, 54);
        try { m.comments = "DECUPA.VIDEO " + texto; } catch (eC) {}
      try { if (e.dur) { m.end = _num(e.t) + _num(e.dur); } } catch (eD) {}
      try { m.setColorByIndex(4); } catch (eK) {}
      n++;
    } catch (e2) {}
  }
  return "OK " + n + " marcadores de texto";
}

$.global.editarProjetoPath = editarProjetoPath;
$.global.editarProjetoId = editarProjetoId;
$.global.editarTrilhaSelecionada = editarTrilhaSelecionada;
$.global.editarMusicasDoProjeto = editarMusicasDoProjeto;
$.global.editarInserirMusica = editarInserirMusica;
$.global.editarInserirNarracao = editarInserirNarracao;
$.global.editarAplicarJanelaTrilha = editarAplicarJanelaTrilha;
$.global.editarPlayhead = editarPlayhead;
$.global.editarGerarGrid = editarGerarGrid;
$.global.editarLimparGrid = editarLimparGrid;
$.global.editarLerGrid = editarLerGrid;
$.global.editarLerMarkers = editarLerMarkers;
$.global.editarLerMarkersDetalhados = editarLerMarkersDetalhados;
$.global.editarQuantizarMarkers = editarQuantizarMarkers;
$.global.editarApagarMarkersLote = editarApagarMarkersLote;
$.global.editarApagarMarkersPorGuid = editarApagarMarkersPorGuid;
$.global.editarPromoverMarkerDrop = editarPromoverMarkerDrop;
$.global.editarLerTrilhaTimeline = editarLerTrilhaTimeline;
$.global.editarPlantarMarkers = editarPlantarMarkers;
$.global.editarCriarTrackVideo = editarCriarTrackVideo;
$.global.editarSnap = editarSnap;
$.global.editarMoverAudioSelecionado = editarMoverAudioSelecionado;
$.global.editarVigiaCamadas = editarVigiaCamadas;
$.global.editarDumpTimeline = editarDumpTimeline;
$.global.editarDumpProjeto = editarDumpProjeto;
$.global.editarInserirClipes = editarInserirClipes;
$.global.editarDesfazerOperacao = editarDesfazerOperacao;
$.global.editarInserirClipesNaTrack = editarInserirClipesNaTrack;
$.global.editarAplicarKeyframesVolume = editarAplicarKeyframesVolume;
$.global.editarAplicarGanho = editarAplicarGanho;
$.global.editarDesabilitarTrechos = editarDesabilitarTrechos;
$.global.editarAplicarEQ = editarAplicarEQ;
$.global.editarMarcadores = editarMarcadores;
