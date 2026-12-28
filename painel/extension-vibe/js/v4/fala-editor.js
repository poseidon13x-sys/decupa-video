/* DECUPA.VIDEO v4 — fala-editor.js
   O editor ÚNICO por palavra (spec FALAS 2026-08-26, D3/§4.4): o textoRiscavel
   de fala-ui.js extraído, agora sobre um TRECHO PROJETADO do livro
   (livro-falas.js) e falando em PATCH de decisão — nunca em manifesto.

   VIBE.falaEditor.palavras(trecho, aoDecidir[, opcoes]) → <div.fala-texto> com um
   botão por palavra (.fala-palavra[.fora][.vicio][.vicio-<tipo>][.marcador]) e uma
   fichinha por pausa (.fala-pausa[.cortada], «∿ 0,6s»), na ordem de
   fala.js::eventosDoTake. Clique numa palavra → aoDecidir({palavrasFora:[…]});
   numa pausa → aoDecidir({pausasCortadas:[…]}). Texto entra por textContent
   (nunca innerHTML): palavra transcrita é dado, não marcação.

   Vícios (fala 2.0): .vicio = a palavra sai no «tirar vícios» (o vicio:true do
   motor; com opcoes.perfil, também o que fala.js::vicioNoPerfil diz que esse
   perfil corta); .vicio-<tipo> = o tipo que o motor detectou (hesitacao,
   repeticao, fragmento, reinicio, reparo, pista, marcador, regionalismo,
   outra_voz…); .marcador = detectada e mantida pelo perfil do motor — só
   destaque, nunca nasce riscada. O title diz o tipo em língua leiga
   («hesitação», «repetição», «voz de fora»…) e o que o clique faz.

   Seleção por arrasto (26/09): clicar e arrastar sobre as palavras marca uma
   região (.selecionada) e mostra a barra .fala-selecao («N palavras
   selecionadas · Riscar (Delete) · Cancelar»); Delete/Backspace riscam todas
   numa decisão só (fala.js::riscarPalavras), Esc solta, Shift+clique estende.
   Com seleção ativa o painel reserva Delete/Backspace/Esc para si
   (__adobe_cep__.registerKeyEventsInterest) e devolve ao soltar.

   ouvir(trecho, botao) / pararAudio() vieram de fala-ui.js: prévia do WAV da
   análise (pastaAnalise/audio/<audioId>.wav) entre previewIn e previewOut,
   com fallback para a mídia original. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var audioAtual = null, botaoAudioAtual = null;

  function F() { return VIBE.falaCompleta; }
  function texto(v) { return String(v == null ? "" : v); }
  function numero(v, padrao) { var n = Number(v); return isFinite(n) ? n : (padrao || 0); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function el(tag, classe, valor) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (valor != null) { e.textContent = texto(valor); }
    return e;
  }
  function fmtPausa(pausa) {
    var dur = numero(pausa.dur, numero(pausa.end, 0) - numero(pausa.start, 0));
    return "∿ " + Math.max(0, dur).toFixed(1).replace(".", ",") + "s";
  }

  /* tipo do motor como pedaço de nome de classe: vem do manifesto, então só [a-z0-9_] */
  function tipoDaPalavra(w) {
    return texto(w && w.vicio_tipo).toLowerCase().replace(/[^a-z0-9_]/g, "");
  }
  /* sai = a palavra sai no «tirar vícios» (fala.js::vicioNoPerfil) */
  function classeDaPalavra(w, sai) {
    var c = "fala-palavra" + (w.fora ? " fora" : "") + (sai ? " vicio" : ""), tipo = tipoDaPalavra(w);
    if (tipo) { c += " vicio-" + tipo; }
    if (w.marcador === true) { c += " marcador"; }
    return c;
  }
  var DICA_ARRASTO = " · arraste para selecionar várias (Delete risca todas)";
  function tituloDaPalavra(w, sai) {
    var acao = (w.fora ? "clique traz a palavra de volta" : "clique risca esta palavra") + DICA_ARRASTO, tipo = tipoDaPalavra(w);
    if (!tipo && !sai) { return acao; }
    return (tipo ? F().rotuloVicio(tipo) : "vício de fala") +
      (sai ? " · sai ao tirar os vícios" : " · fica no texto") + " · " + acao;
  }

  /* ---------- teclas reservadas ao painel enquanto há seleção (CEP) ----------
     Num painel CEP as teclas vão para o Premiere se ninguém as reservar — e no
     Premiere, Delete apaga o que está selecionado na timeline. Enquanto o editor
     tem uma seleção ativa, reserva Delete/Backspace/Esc (códigos virtuais do SO:
     Windows 46/8/27, Mac 117/51/53); ao soltar a seleção, devolve. Fora do CEP
     (testes, navegador) não faz nada. */
  var TECLAS_WIN = [46, 8, 27], TECLAS_MAC = [117, 51, 53];
  function ehMac() {
    try { return /mac/i.test(String((window.navigator && window.navigator.platform) || "")); } catch (e) { return false; }
  }
  function reservarTeclas(ligar) {
    try {
      var cep = window.__adobe_cep__;
      if (!cep || typeof cep.registerKeyEventsInterest !== "function") { return; }
      if (!ligar) { cep.registerKeyEventsInterest(""); return; }
      var codigos = ehMac() ? TECLAS_MAC : TECLAS_WIN, lista = [], i;
      for (i = 0; i < codigos.length; i++) { lista.push({ keyCode: codigos[i] }); }
      cep.registerKeyEventsInterest(JSON.stringify(lista));
    } catch (e2) {}
  }
  function ehDelete(ev) {
    return ev.key === "Delete" || ev.key === "Del" || ev.key === "Backspace" || ev.keyCode === 46 || ev.keyCode === 8;
  }
  function ehEsc(ev) { return ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27; }
  function focoEmCampo() {
    var foco = document.activeElement, tag = foco && foco.tagName ? String(foco.tagName).toUpperCase() : "";
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!(foco && foco.isContentEditable);
  }
  function semClasse(no, nome) {
    no.className = (" " + no.className + " ").replace(" " + nome + " ", " ").replace(/^\s+|\s+$/g, "");
  }
  function comClasse(no, nome) {
    if ((" " + no.className + " ").indexOf(" " + nome + " ") < 0) { no.className = (no.className ? no.className + " " : "") + nome; }
  }

  /* trecho: {palavras, pausas, decisao, perfilLimpeza} projetado; aoDecidir(patch);
     opcoes.perfil (opcional): o perfil de vícios da tela («limpo|natural|verbatim»
     ou objeto) — sem ele, .vicio é só o vicio:true do motor, como sempre.

     Seleção por arrasto (pedido do dono, 26/09): mousedown numa palavra e
     arrastar por outras marca a região (.selecionada, ≥ 2 palavras); ao soltar
     aparece UMA barra no rodapé («N palavras selecionadas · Riscar (Delete) ·
     Cancelar»); Delete/Backspace ou o botão riscam TODAS numa decisão só
     (fala.js::riscarPalavras) — se todas já estão riscadas, trazem de volta;
     Esc ou Cancelar soltam; Shift+clique estende da última palavra clicada.
     Um clique simples continua alternando uma palavra; com seleção ativa, o
     clique só solta a seleção. Os ouvintes de document (mouseup/keydown) só
     existem enquanto há arrasto/seleção e se desligam sozinhos se o editor
     sair do DOM. */
  function palavras(trecho, aoDecidir, opcoes) {
    trecho = trecho || {};
    var raiz = el("div", "fala-texto"), lista = trecho.palavras || [], pausas = trecho.pausas || [];
    var decisao = trecho.decisao || {}, eventos = F().eventosDoTake({ palavras: lista, pausas: pausas }), i;
    var perfil = (opcoes && opcoes.perfil) || "";
    var botoesPalavra = [], sel = { ancora: -1, ate: -1, arrastando: false, ativa: false, moveu: false };
    var barra = null, barraConta = null, barraAcao = null, suprimirClique = false, globaisLigados = false;
    function decidir(patch) { if (typeof aoDecidir === "function") { aoDecidir(patch); } }

    function faixa() {
      var out = [], a, b, k;
      if (sel.ancora < 0 || sel.ate < 0) { return out; }
      a = Math.min(sel.ancora, sel.ate); b = Math.max(sel.ancora, sel.ate);
      for (k = a; k <= b; k++) { if (botoesPalavra[k]) { out.push(k); } }
      return out;
    }
    function todasFora(ids) {
      var k;
      if (!ids.length) { return false; }
      for (k = 0; k < ids.length; k++) { if (!(lista[ids[k]] && lista[ids[k]].fora)) { return false; } }
      return true;
    }
    function pintarSelecao() {
      var ids = faixa(), dentro = {}, k;
      for (k = 0; k < ids.length; k++) { dentro[ids[k]] = true; }
      for (k = 0; k < botoesPalavra.length; k++) {
        if (!botoesPalavra[k]) { continue; }
        if (dentro[k] && ids.length > 1) { comClasse(botoesPalavra[k], "selecionada"); } else { semClasse(botoesPalavra[k], "selecionada"); }
      }
    }
    function mostrarBarra() {
      var ids = faixa(), n = ids.length, voltar = todasFora(ids);
      if (!barra) {
        barra = el("div", "fala-selecao");
        barraConta = el("span", "fala-selecao-conta", "");
        barraAcao = el("button", "fala-selecao-btn principal", "Riscar (Delete)"); barraAcao.type = "button";
        barraAcao.addEventListener("click", function () { aplicar(); });
        var cancelar = el("button", "fala-selecao-btn", "Cancelar"); cancelar.type = "button";
        cancelar.title = "solta a seleção · tecla Esc";
        cancelar.addEventListener("click", function () { limpar(); });
        barra.appendChild(barraConta); barra.appendChild(barraAcao); barra.appendChild(cancelar);
        raiz.appendChild(barra);
      }
      barraConta.textContent = n + (n === 1 ? " palavra selecionada" : " palavras selecionadas");
      barraAcao.textContent = (voltar ? "Trazer de volta" : "Riscar") + " (Delete)";
      barraAcao.title = (voltar ? "traz de volta todas as palavras selecionadas" : "risca todas as palavras selecionadas") + " · tecla Delete";
    }
    function esconderBarra() {
      if (barra) { try { raiz.removeChild(barra); } catch (e) {} barra = null; barraConta = null; barraAcao = null; }
    }
    function ligarGlobais(ligar) {
      if (!document.addEventListener || ligar === globaisLigados) { return; }
      if (ligar) { document.addEventListener("keydown", aoTeclar); document.addEventListener("mouseup", aoSoltar); }
      else { document.removeEventListener("keydown", aoTeclar); document.removeEventListener("mouseup", aoSoltar); }
      globaisLigados = !!ligar;
    }
    function limpar() {
      sel.ate = -1; sel.arrastando = false; sel.ativa = false; sel.moveu = false;
      semClasse(raiz, "arrastando");
      pintarSelecao(); esconderBarra(); ligarGlobais(false); reservarTeclas(false);
    }
    /* suprimir = o clique que vem logo atrás (Shift+clique) não pode alternar a
       palavra; no arrasto não há clique (mouseup cai noutra palavra), então não
       se deixa a supressão armada para engolir o próximo clique legítimo */
    function ativarSelecao(suprimir) {
      sel.ativa = true; sel.arrastando = false; suprimirClique = !!suprimir;
      pintarSelecao(); mostrarBarra(); ligarGlobais(true); reservarTeclas(true);
    }
    function aplicar() {
      var ids = faixa(), patch;
      if (ids.length < 1) { limpar(); return; }
      patch = F().riscarPalavras(decisao, ids, lista, !todasFora(ids));
      limpar();
      decidir(patch);
    }
    function aoPressionar(ev, k) {
      ev = ev || {};
      if (ev.button != null && ev.button !== 0) { return; }
      var tinhaSelecao = sel.ativa;
      if (ev.shiftKey && sel.ancora >= 0 && sel.ancora !== k) {
        if (ev.preventDefault) { ev.preventDefault(); }
        sel.ate = k; sel.moveu = true;
        ativarSelecao(true);
        return;
      }
      if (tinhaSelecao) { limpar(); }
      suprimirClique = tinhaSelecao;
      sel.ancora = k; sel.ate = k; sel.moveu = false; sel.arrastando = true;
      comClasse(raiz, "arrastando");
      if (ev.preventDefault) { ev.preventDefault(); }
      ligarGlobais(true);
    }
    function aoEntrar(k) {
      if (!sel.arrastando || k === sel.ate) { return; }
      sel.ate = k;
      if (k !== sel.ancora) { sel.moveu = true; }
      pintarSelecao();
    }
    function aoSoltar() {
      if (!sel.arrastando) { return; }
      sel.arrastando = false;
      semClasse(raiz, "arrastando");
      if (raiz.isConnected === false) { limpar(); return; }
      if (sel.moveu && faixa().length > 1) { ativarSelecao(false); }
      else { sel.ate = -1; pintarSelecao(); ligarGlobais(false); }
    }
    function aoTeclar(ev) {
      ev = ev || {};
      if (!sel.ativa) { return; }
      if (raiz.isConnected === false) { limpar(); return; }
      if (focoEmCampo()) { return; }
      if (ehDelete(ev)) { if (ev.preventDefault) { ev.preventDefault(); } aplicar(); }
      else if (ehEsc(ev)) { if (ev.preventDefault) { ev.preventDefault(); } limpar(); }
    }
    raiz.addEventListener("mouseup", aoSoltar);
    raiz.addEventListener("keydown", aoTeclar);

    /* cada chamada recebe ev por parâmetro: os handlers ES5 não capturam o
       último índice do laço por engano */
    function adicionar(ev) {
      var botao;
      if (ev.tipo === "w") {
        var w = lista[ev.i] || {}, sai = F().vicioNoPerfil(w, perfil, trecho.perfilLimpeza);
        botao = el("button", classeDaPalavra(w, sai), texto(w.word).replace(/^\s+|\s+$/g, ""));
        botao.type = "button";
        botao.title = tituloDaPalavra(w, sai);
        botao.addEventListener("click", function () {
          if (suprimirClique) { suprimirClique = false; return; }
          decidir(F().alternarPalavraFora(decisao, ev.i, w));
        });
        botao.addEventListener("mousedown", function (e) { aoPressionar(e, ev.i); });
        botao.addEventListener("mouseenter", function () { aoEntrar(ev.i); });
        botoesPalavra[ev.i] = botao;
      } else {
        var pausa = pausas[ev.i] || {};
        botao = el("button", "fala-pausa" + (pausa.cortada ? " cortada" : ""), fmtPausa(pausa));
        botao.type = "button";
        botao.title = "clique corta esta pausa · clique de novo desfaz";
        botao.addEventListener("click", function () {
          decidir(F().alternarPausaCortada(decisao, pausa));
        });
      }
      raiz.appendChild(botao);
      raiz.appendChild(document.createTextNode(" "));
    }
    for (i = 0; i < eventos.length; i++) { adicionar(eventos[i]); }
    return raiz;
  }

  /* trecho sem word-level: o texto inteiro, com destaque da busca */
  function textoSimples(frase, termo) {
    var raiz = el("div", "fala-texto"), partes = F().partesDestaque(frase, termo), i, pedaco;
    for (i = 0; i < partes.length; i++) {
      pedaco = document.createElement(partes[i].destaque ? "mark" : "span");
      pedaco.textContent = partes[i].texto;
      raiz.appendChild(pedaco);
    }
    return raiz;
  }

  // ---------------------------------------------------------------- ouvir
  function urlArquivo(p) {
    var u = caminho(p);
    return encodeURI("file:///" + u.replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  function pastaTrabalho() {
    try { return caminho(VIBE.ponte && VIBE.ponte.pastaTrabalho && VIBE.ponte.pastaTrabalho()); } catch (e) { return ""; }
  }
  function existe(p) {
    try { return !!(p && VIBE.env && VIBE.env.fs && VIBE.env.fs.existsSync(p)); } catch (e) { return false; }
  }
  function juntar() {
    var partes = [], i;
    for (i = 0; i < arguments.length; i++) { if (texto(arguments[i])) { partes.push(caminho(arguments[i]).replace(/\/+$/, "")); } }
    try { if (VIBE.env && VIBE.env.join) { return caminho(VIBE.env.join.apply(null, partes)); } } catch (e) {}
    return partes.join("/");
  }
  function caminhoAudio(trecho) {
    trecho = trecho || {};
    var audioId = texto(trecho.audioId || trecho.src), candidatos = [], i;
    if (trecho.pastaAnalise) { candidatos.push(juntar(trecho.pastaAnalise, "audio", audioId + ".wav")); }
    if (pastaTrabalho()) { candidatos.push(juntar(pastaTrabalho(), "analise_fala", "audio", audioId + ".wav")); }
    for (i = 0; i < candidatos.length; i++) { if (existe(candidatos[i])) { return candidatos[i]; } }
    return caminho(trecho.original || trecho.path || "");
  }
  function pararAudio() {
    if (audioAtual) {
      try { audioAtual.pause(); } catch (e) {}
      audioAtual = null;
    }
    if (botaoAudioAtual) {
      try { botaoAudioAtual.textContent = "Ouvir"; } catch (e2) {}
      botaoAudioAtual = null;
    }
  }
  function ouvir(trecho, botao) {
    if (botaoAudioAtual === botao) { pararAudio(); return; }
    pararAudio();
    trecho = trecho || {};
    var inicio = numero(trecho.previewIn, numero(trecho["in"], 0));
    var fim = numero(trecho.previewOut, numero(trecho.out, 0));
    var alvo = caminhoAudio(trecho);
    if (!alvo) { avisar("Não achei o áudio deste trecho."); return; }
    var audio;
    try { audio = new Audio(urlArquivo(alvo)); }
    catch (e) { avisar("Não consegui ouvir este trecho."); return; }
    audioAtual = audio; botaoAudioAtual = botao;
    if (botao) { botao.textContent = "Parar"; }
    function encerrarSePreciso() {
      var fora = botao && typeof botao.isConnected === "boolean" && !botao.isConnected;
      if (fora || audio.currentTime >= fim - 0.02) { pararAudio(); }
    }
    audio.addEventListener("timeupdate", encerrarSePreciso);
    audio.addEventListener("ended", pararAudio);
    audio.addEventListener("error", function () {
      pararAudio(); avisar("Não consegui ouvir este trecho. Ele continua selecionável.");
    });
    try { audio.currentTime = Math.max(0, inicio); } catch (eSeek) {}
    var tocou = null;
    try { tocou = audio.play(); } catch (ePlay) { pararAudio(); return; }
    if (tocou && tocou["catch"]) { tocou["catch"](function () { pararAudio(); }); }
  }
  function avisar(msg) {
    try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, "info"); } } catch (e) {}
  }

  VIBE.falaEditor = {
    palavras: palavras, textoSimples: textoSimples,
    ouvir: ouvir, pararAudio: pararAudio, caminhoAudio: caminhoAudio, urlArquivo: urlArquivo,
    _tocando: function () { return !!audioAtual; }
  };
})();
