// GEN no DECUPA.VIDEO — host ExtendScript (ES3). Todas as funções devolvem
// "OK <JSON>" ou "ERRO <texto>" e nunca deixam exceção vazar.

var genTicksSeg = 254016000000;

function genEsc(s) {
  s = String(s);
  var saida = "";
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === "\\") saida += "\\\\";
    else if (c === "\"") saida += "\\\"";
    else if (c === "\n" || c === "\r") saida += " ";
    else saida += c;
  }
  return saida;
}

function genErro(msg) {
  return "ERRO " + String(msg).replace(/[\r\n]+/g, " ");
}

function genSeq() {
  if (!app.project || !app.project.activeSequence) return null;
  return app.project.activeSequence;
}

// Varre as tracks de vídeo e devolve os clipes selecionados com índice da track.
function genSelecionados(seq) {
  var achados = [];
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var track = seq.videoTracks[t];
    for (var c = 0; c < track.clips.numItems; c++) {
      var clip = track.clips[c];
      try {
        if (clip.isSelected()) achados.push({ clip: clip, track: t });
      } catch (e) {}
    }
  }
  return achados;
}

// Três pontos temporais revelam direção e velocidade, não apenas a aparência
// do último/primeiro frame. Em clipes curtos, limita e remove duplicatas.
// "quantos" (1 a 3) corta a lista mantendo sempre o frame colado no corte —
// menos capturas alivia sequências aninhadas, onde cada export renderiza o nest.
function genQuantosValido(quantos) {
  quantos = parseInt(quantos, 10);
  if (isNaN(quantos) || quantos < 1 || quantos > 3) return 3;
  return quantos;
}

function genAmostrasTicks(clip, qual, timebase, quantos) {
  quantos = genQuantosValido(quantos);
  var inicio = parseFloat(clip.start.ticks);
  var fimExclusivo = parseFloat(clip.end.ticks);
  var ultimo = fimExclusivo - timebase;
  if (ultimo < inicio) ultimo = inicio;
  var completos = qual === "in" ? [12, 6, 1] : [0, 6, 12];
  var offsets = qual === "in" ? completos.slice(3 - quantos) : completos.slice(0, quantos);
  var saida = [];
  for (var i = 0; i < offsets.length; i++) {
    var tick = qual === "in" ? fimExclusivo - offsets[i] * timebase : inicio + offsets[i] * timebase;
    if (tick < inicio) tick = inicio;
    if (tick > ultimo) tick = ultimo;
    var texto = String(tick);
    var repetido = false;
    for (var j = 0; j < saida.length; j++) if (saida[j] === texto) repetido = true;
    if (!repetido) saida.push(texto);
  }
  return saida;
}

function genArrayJson(valores) {
  var partes = [];
  for (var i = 0; i < valores.length; i++) partes.push("\"" + genEsc(valores[i]) + "\"");
  return "[" + partes.join(",") + "]";
}

function genInfo() {
  try {
    var seq = genSeq();
    if (!seq) return genErro("Nenhuma sequência ativa. Abre uma sequência no Premiere.");
    var timebase = parseFloat(seq.timebase);
    return "OK {\"projeto\":\"" + genEsc(app.project.name) + "\",\"sequencia\":\"" + genEsc(seq.name) +
      "\",\"sequenceID\":\"" + genEsc(seq.sequenceID) +
      "\",\"fps\":" + (genTicksSeg / timebase) + ",\"largura\":" + seq.frameSizeHorizontal +
      ",\"altura\":" + seq.frameSizeVertical + ",\"timebase\":\"" + genEsc(seq.timebase) + "\"}";
  } catch (e) { return genErro("genInfo: " + e.toString()); }
}

function genPegarCorte(quantos) {
  try {
    var seq = genSeq();
    if (!seq) return genErro("Nenhuma sequência ativa.");
    var sel = genSelecionados(seq);
    if (sel.length !== 2) return genErro("Seleciona exatamente 2 clipes de vídeo na timeline (achei " + sel.length + ").");
    var a = sel[0], b = sel[1];
    if (parseFloat(a.clip.start.ticks) > parseFloat(b.clip.start.ticks)) { var tmp = a; a = b; b = tmp; }
    if (parseFloat(a.clip.end.ticks) > parseFloat(b.clip.start.ticks) + parseFloat(seq.timebase) / 2)
      return genErro("Os clipes se sobrepõem — seleciona dois clipes em sequência (A termina, B começa).");
    var timebase = parseFloat(seq.timebase);
    var amostrasA = genAmostrasTicks(a.clip, "in", timebase, quantos);
    var amostrasB = genAmostrasTicks(b.clip, "out", timebase, quantos);
    var inTicks = amostrasA[amostrasA.length - 1];
    var outTicks = amostrasB[0];
    // parseFloat nos DOIS lados: `clip.end.ticks` é string no ExtendScript e
    // genAmostrasTicks devolve String(tick) — sem isso o "+" concatena texto e
    // a média vira um número astronômico (medido ao vivo 02/09: o corte de
    // ~1,21 s virou 1.32432300000175e+23, que joga a transição a 521 bilhões
    // de segundos do início da sequência).
    var corte = (parseFloat(a.clip.end.ticks) + parseFloat(outTicks)) / 2;
    var trackTopo = a.track > b.track ? a.track : b.track;
    return "OK {\"clipA\":{\"nome\":\"" + genEsc(a.clip.name) + "\",\"ticks\":\"" + inTicks + "\",\"amostras\":" + genArrayJson(amostrasA) + "}," +
      "\"clipB\":{\"nome\":\"" + genEsc(b.clip.name) + "\",\"ticks\":\"" + outTicks + "\",\"amostras\":" + genArrayJson(amostrasB) + "}," +
      "\"corteTicks\":\"" + corte + "\",\"trackTopo\":" + trackTopo + "}";
  } catch (e) { return genErro("genPegarCorte: " + e.toString()); }
}

function genPegarUm(qual, quantos) {
  try {
    var seq = genSeq();
    if (!seq) return genErro("Nenhuma sequência ativa.");
    var sel = genSelecionados(seq);
    if (sel.length !== 1) return genErro("Seleciona exatamente 1 clipe de vídeo (achei " + sel.length + ").");
    var clip = sel[0].clip;
    var timebase = parseFloat(seq.timebase);
    var amostras = genAmostrasTicks(clip, qual, timebase, quantos);
    var ticks = qual === "in" ? amostras[amostras.length - 1] : amostras[0];
    return "OK {\"nome\":\"" + genEsc(clip.name) + "\",\"ticks\":\"" + ticks + "\",\"amostras\":" +
      genArrayJson(amostras) + ",\"track\":" + sel[0].track + "}";
  } catch (e) { return genErro("genPegarUm: " + e.toString()); }
}

// Captura o frame no tempo dado: posiciona o CTI e exporta PNG renderizado via QE.
// O export de frame acompanha o Toggle Proxies do Premiere, então desligamos proxies
// somente durante a captura e restauramos exatamente o estado anterior no finally.
// Peculiaridades do QE (validadas ao vivo 01/08): o caminho precisa de BACKSLASH
// e o exportFramePNG acrescenta ".png" sozinho — então recebemos o caminho final
// com .png (forward-slash, lei da casa) e passamos pro QE a base sem extensão.
function genCapturar(ticksStr, caminhoFS) {
  var proxiesAntes = 0;
  var restaurarProxies = false;
  try {
    var seq = genSeq();
    if (!seq) return genErro("Nenhuma sequência ativa.");

    // API oficial do Premiere: força a mídia de alta resolução mesmo quando o
    // editor está trabalhando com o botão Toggle Proxies ligado.
    proxiesAntes = Number(app.getEnableProxies());
    if (proxiesAntes === 1) {
      app.setEnableProxies(0);
      restaurarProxies = true;
      if (Number(app.getEnableProxies()) !== 0)
        return genErro("Não consegui desligar os proxies para capturar em qualidade máxima.");
      // Dá ao monitor tempo para invalidar o frame proxy antes do export.
      $.sleep(200);
    }

    seq.setPlayerPosition(String(ticksStr));
    app.enableQE();
    var qs = qe.project.getActiveSequence();
    if (!qs) return genErro("QE sem sequência ativa.");
    var semExt = caminhoFS.replace(/\.png$/i, "");
    // Backslash só no QE do Windows (validado ao vivo 01/08); no Mac vale a
    // regra da casa: barra normal.
    var nativo = String($.os).indexOf("Windows") === 0
      ? semExt.split("/").join(String.fromCharCode(92))
      : semExt;
    qs.exportFramePNG(qs.CTI.timecode, nativo);
    var arq = new File(semExt + ".png");
    for (var tent = 0; tent < 40 && !arq.exists; tent++) { $.sleep(100); }
    if (!arq.exists) return genErro("exportFramePNG não gerou o arquivo (" + semExt + ".png).");
    return "OK {\"arquivo\":\"" + genEsc(semExt + ".png") + "\"}";
  } catch (e) { return genErro("genCapturar: " + e.toString()); }
  finally {
    if (restaurarProxies) {
      try { app.setEnableProxies(1); } catch (eRestaurar) {}
    }
  }
}

function genAcharOuCriarBin(nome) {
  var raiz = app.project.rootItem;
  for (var i = 0; i < raiz.children.numItems; i++) {
    var filho = raiz.children[i];
    if (filho.name === nome && filho.type === 2 /* BIN */) return filho;
  }
  return raiz.createBin(nome);
}

function genTrackLivre(seq, trackMinima, inicioSeg, fimSeg) {
  for (var t = trackMinima; t < seq.videoTracks.numTracks; t++) {
    var track = seq.videoTracks[t];
    var livre = true;
    for (var c = 0; c < track.clips.numItems; c++) {
      var clip = track.clips[c];
      if (clip.start.seconds < fimSeg && clip.end.seconds > inicioSeg) { livre = false; break; }
    }
    if (livre) return t;
  }
  return -1;
}

function genItemNoBin(bin, nome) {
  for (var i = bin.children.numItems - 1; i >= 0; i--) {
    if (bin.children[i].name === nome) return bin.children[i];
  }
  return null;
}

// Importa o MP4 gerado pro bin DECUPA.VIDEO ▸ TRANSIÇÕES IA e faz overwrite centrado
// no corte. Reinserir a mesma geração reaproveita o item já importado (sem
// duplicar), e depois do addTracks a track livre é procurada de novo — a posição
// onde a track nova nasce varia, então assumir "última track" pode cair em conteúdo.
function genInserir(arquivoFS, corteTicks, duracaoSeg, trackMinima, sequenceIdEsperada) {
  try {
    var seq = genSeq();
    if (seq && (!sequenceIdEsperada || String(seq.sequenceID) !== String(sequenceIdEsperada)))
      return genErro("A sequência mudou desde a fotografia da inserção. Nada foi alterado.");
    if (!seq) return genErro("Nenhuma sequência ativa.");

    // A ponte (ponte.js::escArg) entrega TODO argumento como TEXTO — inclusive
    // os que o painel mandou como Number. Em ES3, "5" + 1 é "51" e 39.29 + "5"
    // é "39.295": a busca de track começava num índice que não existe e a
    // janela da transição colapsava num ponto. Medido ao vivo em 03/09 (CDP
    // 8088, "Sequência 01", 9 tracks, V7 livre no trecho): genTrackLivre(seq,
    // "5" + 1, …) = -1; com parseInt, 6. A conversão mora AQUI, na porta, e
    // nada abaixo pode confiar no tipo que chegou.
    duracaoSeg = parseFloat(duracaoSeg);
    if (isNaN(duracaoSeg) || duracaoSeg <= 0) return genErro("Duração da transição inválida. Gere de novo.");
    trackMinima = parseInt(trackMinima, 10);
    if (isNaN(trackMinima) || trackMinima < 0) trackMinima = 0;
    // O job guarda o trackTopo da hora da geração; se o editor apagou tracks
    // desde então, o índice aponta pra fora da sequência. Aí a transição entra
    // no topo do que existe hoje em vez de travar.
    if (trackMinima > seq.videoTracks.numTracks - 1) trackMinima = seq.videoTracks.numTracks - 1;
    var corteSeg = parseFloat(corteTicks) / genTicksSeg;
    // Gerações anteriores ao conserto da média de ticks (02/09) guardam um corte
    // de 1e23 ticks; inserir isso joga a transição a bilhões de segundos.
    var fimSequenciaSeg = parseFloat(seq.end) / genTicksSeg;
    if (isNaN(corteSeg) || (!isNaN(fimSequenciaSeg) && corteSeg > fimSequenciaSeg))
      return genErro("O corte dessa geração está fora da sequência. Gere a transição de novo.");

    var bin = genAcharOuCriarBin("DECUPA.VIDEO ▸ TRANSIÇÕES IA");
    var nomeBase = arquivoFS.split("/").pop();
    var item = genItemNoBin(bin, nomeBase);
    if (!item) {
      var ok = app.project.importFiles([arquivoFS], true, bin, false);
      if (!ok) return genErro("importFiles falhou pro arquivo " + arquivoFS);
      item = genItemNoBin(bin, nomeBase);
    }
    if (!item) return genErro("Não achei \"" + nomeBase + "\" no bin DECUPA.VIDEO ▸ TRANSIÇÕES IA depois de importar.");

    var inicioSeg = corteSeg - duracaoSeg / 2;
    if (inicioSeg < 0) inicioSeg = 0;
    var fimSeg = inicioSeg + duracaoSeg;

    var alvo = genTrackLivre(seq, trackMinima + 1, inicioSeg, fimSeg);
    if (alvo < 0) {
      // A track de socorro tem que nascer NO TOPO. Medido ao vivo em 02/09
      // (Premiere 2026, CDP 8088): `addTracks(1)` sem argumentos põe a track
      // nova no ÍNDICE 0 — embaixo de tudo — e ainda cria uma track de ÁUDIO
      // junto. Embaixo ela é inútil (a busca começa acima do corte), então o
      // editor levava o erro na cara e ganhava uma track de vídeo + uma de
      // áudio a cada clique; e, pior, nascer embaixo EMPURRA todos os índices,
      // fazendo o trackTopo fotografado apontar pra outra track.
      // A assinatura do QE é (numVídeo, índiceVídeo, numÁudio, índiceÁudio,
      // numSubmix, índiceSubmix): com ela sai 1 track de vídeo no topo e
      // ZERO de áudio (medido: áudio ficou parado em 13).
      var antes = seq.videoTracks.numTracks;
      try {
        app.enableQE();
        qe.project.getActiveSequence().addTracks(1, antes, 0, 0, 0, 0);
      } catch (e2) {}
      alvo = genTrackLivre(seq, trackMinima + 1, inicioSeg, fimSeg);
      if (alvo < 0) return genErro("Sem track de vídeo livre acima do corte e não consegui criar uma. Adiciona uma track vazia e tenta de novo.");
    }
    seq.videoTracks[alvo].overwriteClip(item, inicioSeg);
    return "OK {\"track\":" + alvo + ",\"inicioSeg\":" + inicioSeg + "}";
  } catch (e) { return genErro("genInserir: " + e.toString()); }
}
