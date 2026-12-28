/* DECUPA.VIDEO v4 — fala-ui.js
   A tela da FALA (hoje a etapa 6 «Fala» da aba Produzir; antes do cutover F6
   ela era a sub-aba Montar ▸ Fala): a IA vira lente, nunca porteiro. Abre
   mostrando tudo. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui, h = ui.h, ponte = VIBE.ponte, env = VIBE.env;
  var F = VIBE.falaCompleta;
  var raizAtual = null, audioAtual = null, botaoAudioAtual = null;
  var FRASE_SEM_ST = "crie a sequência de trabalho pela música ou pelo Diretor IA";

  function texto(v) { return String(v == null ? "" : v); }
  function numero(v, padrao) {
    var n = Number(v);
    return isFinite(n) ? n : (padrao || 0);
  }
  /* ui.h trata o terceiro argumento como HTML. Dados do manifesto entram sempre
     por textContent para nome, palavra e título nunca virarem marcação. */
  function elementoTexto(tag, classe, valor) {
    var el = h(tag, classe);
    el.textContent = texto(valor);
    return el;
  }

  function erroLeigo(e) {
    return String((e && e.message) || e || "Não consegui concluir.")
      .replace(/^ERRO[: ]*/i, "");
  }
  function caminho(v) { return String(v || "").replace(/\\/g, "/"); }
  function absoluto(v) { return /^[a-zA-Z]:\//.test(caminho(v)) || caminho(v).charAt(0) === "/"; }
  function urlArquivo(p) {
    var u = caminho(p);
    return encodeURI("file:///" + u.replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  function fmtDur(s) {
    s = Math.max(0, Number(s) || 0);
    var m = Math.floor(s / 60), ss = Math.round(s - m * 60);
    if (ss === 60) { m++; ss = 0; }
    return (m ? m + ":" + (ss < 10 ? "0" : "") + ss : s.toFixed(1).replace(".", ",") + "s");
  }
  function unico(lista) {
    var vistos = {}, out = [], i, p, chave;
    for (i = 0; i < (lista || []).length; i++) {
      p = caminho(lista[i]); chave = p.toLowerCase();
      if (!p || vistos[chave]) { continue; }
      vistos[chave] = true; out.push(p);
    }
    return out;
  }
  function canon(v) { return caminho(v).toLowerCase(); }
  function lerRelinks() {
    try { return (((ponte.lerMemoria() || {}).falaRelinks || {}).porCaminho) || {}; }
    catch (e) { return {}; }
  }
  function aplicarRelinks(estado) {
    var mapa = lerRelinks(), i, novo;
    for (i = 0; i < (estado.blocos || []).length; i++) {
      novo = mapa[canon(estado.blocos[i].path)];
      if (novo) {
        estado.blocos[i].path = caminho(novo);
        estado.blocos[i].arquivo = F.basename(novo);
      }
    }
    return estado;
  }
  function salvarRelink(antigo, novo) {
    var mapa = {}, chave = canon(antigo);
    if (!chave || !novo) { return; }
    mapa[chave] = caminho(novo);
    ponte.salvarMemoria({ falaRelinks: { porCaminho: mapa } });
  }

  function caminhoManifesto(mem) {
    var dec = (mem && mem.decupagens) || {}, valor = dec.fala || "";
    if (!valor) { return ""; }
    if (absoluto(valor)) { return caminho(valor); }
    var pasta = ponte.pastaTrabalho && ponte.pastaTrabalho();
    return pasta && env && env.join ? env.join(pasta, valor) : "";
  }
  /* F1 (spec FALAS D1/D4): quando o livro de falas existe, a tela lê a
     projeção dele (trechos com decisões aplicadas) em vez do manifesto legado —
     uma verdade só entre a etapa 6 e a aba FALAS até a F2 aposentar esta tela. */
  function livro() {
    var l = VIBE.livroFalas;
    try { return (l && l.existe && l.existe() && l.entradas().length) ? l : null; } catch (e) { return null; }
  }
  function manifestoDoLivro(l) {
    var lista = l.trechos(), man = { originais: {}, midias: {}, takes: [], livro: true }, i, t;
    for (i = 0; i < lista.length; i++) {
      t = lista[i];
      var chave = t.src + "@" + t.entradaId;   // dois C0001 em lotes diferentes não colidem
      man.originais[chave] = t.original; man.midias[chave] = t.midia;
      man.takes.push({ src: chave, "in": t["in"], out: t.out, texto: t.texto, pilha: t.pilha,
        falante: t.falante, audio_id: t.audioId, preview_in: t.previewIn, preview_out: t.previewOut,
        palavras: t.palavras, pausas: t.pausas, source_path: t.original,
        trecho_id: t.id, pasta_analise: t.pastaAnalise, escolhido: t.escolhido, ordem: t.ordem });
    }
    return man;
  }
  function lerManifesto() {
    var l = livro();
    if (l) { try { return manifestoDoLivro(l); } catch (eL) {} }
    try {
      var mem = ponte.lerMemoria() || {}, p = caminhoManifesto(mem);
      if (p && env && env.fs && env.fs.existsSync(p)) {
        var manifesto = JSON.parse(env.fs.readFileSync(p, "utf8"));
        return F.enriquecerComVad(manifesto, function (audioId) {
          try {
            var pasta = ponte.pastaTrabalho && ponte.pastaTrabalho();
            if (!pasta || !env.join) { return null; }
            var vad = env.join(pasta, "analise_fala", "transcripts", texto(audioId) + ".vad.json");
            if (!env.fs.existsSync(vad)) { return null; }
            return JSON.parse(env.fs.readFileSync(vad, "utf8"));
          } catch (eVad) { return null; }
        });
      }
    } catch (e) {}
    return null;
  }
  /* com o livro, a edição vira decisão (patch) — o manifesto no disco não muda */
  function gravarNoLivro(l, anterior, novo) {
    var i, a, b, da, db;
    for (i = 0; i < (novo.takes || []).length; i++) {
      a = (anterior.takes || [])[i] || {}; b = novo.takes[i] || {};
      if (!b.trecho_id) { continue; }
      da = F.decisaoDoTake(a); db = F.decisaoDoTake(b);
      if (JSON.stringify(da) !== JSON.stringify(db)) {
        l.decidir(b.trecho_id, db, { "in": b["in"], out: b.out, texto: b.texto });
      }
    }
    return true;
  }
  function salvarManifesto(manifesto) {
    var tmp = "";
    try {
      var mem = ponte.lerMemoria() || {}, p = caminhoManifesto(mem);
      if (!p || !env || !env.fs) { return false; }
      tmp = p + ".tmp";
      /* Ordem atômica: escreve completo, preserva o alvo anterior e só então troca. */
      env.fs.writeFileSync(tmp, JSON.stringify(manifesto, null, 1), "utf8");
      try {
        if (env.fs.existsSync(p)) { env.fs.copyFileSync(p, p + ".bak"); }
      } catch (eBak) {}
      env.fs.renameSync(tmp, p);
      return true;
    } catch (e) {
      try { if (tmp && env.fs.existsSync(tmp)) { env.fs.unlinkSync(tmp); } } catch (eTmp) {}
      return false;
    }
  }
  function lerFontes(manifesto) {
    try {
      var mem = ponte.lerMemoria() || {};
      var guardadas = mem.falaFontes && mem.falaFontes.arquivos;
      if (guardadas instanceof Array && guardadas.length) { return unico(guardadas); }
    } catch (e) {}
    return F.fontesDoManifesto(manifesto || {});
  }
  function salvarFontes(fontes, antigas) {
    fontes = unico(fontes); antigas = unico(antigas || []);
    var idsAntigos = F.identidadesDeArquivos(antigas), idsNovos = F.identidadesDeArquivos(fontes);
    var marcas = {}, k;
    for (k in idsAntigos) { if (idsAntigos.hasOwnProperty(k)) { marcas[idsAntigos[k]] = false; } }
    for (k in idsNovos) { if (idsNovos.hasOwnProperty(k)) { marcas[idsNovos[k]] = true; } }
    ponte.salvarMemoria({ falaFontes: { arquivos: fontes }, falas_marcadas: marcas });
    try {
      if (VIBE.briefing && VIBE.briefing.responder) {
        VIBE.briefing.responder("falasMarcadas", marcas);
      }
    } catch (eB) {}
    return fontes;
  }

  function escolherArquivos(aoEscolher) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true;
    inp.accept = "video/*,audio/*,.mov,.mp4,.m4v,.mts,.m2ts,.mxf,.avi,.mkv," +
      ".mp3,.wav,.m4a,.aac,.flac,.ogg,.aif,.aiff,.MOV,.MP4,.MTS,.MP3,.WAV";
    inp.style.display = "none";
    inp.addEventListener("change", function () {
      var arquivos = inp.files || [], out = [], i;
      for (i = 0; i < arquivos.length; i++) { if (arquivos[i].path) { out.push(arquivos[i].path); } }
      if (!out.length) { ui.toast("Nenhum arquivo foi escolhido.", "info"); }
      else { aoEscolher(out); }
      try { if (inp.parentNode) { inp.parentNode.removeChild(inp); } } catch (e) {}
    });
    document.body.appendChild(inp); inp.click();
  }

  function editorUnico() { return VIBE.falaEditor || null; }
  function pararAudio() {
    /* F1 (spec FALAS D3): o editor único é o dono do áudio quando está carregado */
    if (editorUnico() && editorUnico().pararAudio) { try { editorUnico().pararAudio(); } catch (eE) {} }
    if (audioAtual) {
      try { audioAtual.pause(); } catch (e) {}
      audioAtual = null;
    }
    if (botaoAudioAtual) { botaoAudioAtual.textContent = "Ouvir"; botaoAudioAtual = null; }
  }
  function caminhoAudio(bloco) {
    try {
      var pasta = ponte.pastaTrabalho && ponte.pastaTrabalho();
      if (pasta && env && env.join && env.fs) {
        var wav = env.join(pasta, "analise_fala", "audio", bloco.audioId + ".wav");
        if (env.fs.existsSync(wav)) { return wav; }
      }
    } catch (e) {}
    return bloco.path;
  }
  function ouvir(bloco, botao, take) {
    if (editorUnico() && editorUnico().ouvir) {
      editorUnico().ouvir({ audioId: bloco.audioId, original: bloco.path, previewIn: bloco.previewIn,
        previewOut: bloco.previewOut, pastaAnalise: (take && take.pasta_analise) || "" }, botao);
      return;
    }
    if (botaoAudioAtual === botao) { pararAudio(); return; }
    pararAudio();
    var fim = Number(bloco.previewOut), inicio = Number(bloco.previewIn);
    var audio = new Audio(urlArquivo(caminhoAudio(bloco)));
    audioAtual = audio; botaoAudioAtual = botao; botao.textContent = "Parar";
    function encerrarSePreciso() {
      if (!raizAtual || !raizAtual.isConnected || audio.currentTime >= fim - 0.02) { pararAudio(); }
    }
    audio.addEventListener("timeupdate", encerrarSePreciso);
    audio.addEventListener("ended", pararAudio);
    audio.addEventListener("error", function () {
      pararAudio(); ui.toast("Não consegui ouvir este bloco. O arquivo continua selecionável.", "info");
    });
    try { audio.currentTime = Math.max(0, inicio); } catch (eSeek) {}
    var tocou = audio.play();
    if (tocou && tocou.catch) { tocou.catch(function () { pararAudio(); }); }
  }

  function textoComDestaque(frase, termo) {
    var el = h("div", "fala-texto"), partes = F.partesDestaque(frase, termo), i, pedaco;
    for (i = 0; i < partes.length; i++) {
      pedaco = document.createElement(partes[i].destaque ? "mark" : "span");
      pedaco.textContent = partes[i].texto; el.appendChild(pedaco);
    }
    return el;
  }

  function textoRiscavel(manifesto, bloco, aplicarMudanca) {
    var take = (manifesto.takes || [])[bloco.iTake] || {};
    /* F1 (spec FALAS D3): UM editor por palavra. Quando fala-editor.js está
       carregado, ele desenha; o patch de decisão que ele devolve vira o take
       projetado e o chamador continua recebendo um manifesto novo (a
       persistência decide se grava no livro ou no manifesto legado). */
    if (editorUnico() && editorUnico().palavras && F.aplicarDecisao && F.decisaoDoTake) {
      return editorUnico().palavras({ palavras: take.palavras || [], pausas: take.pausas || [],
        decisao: F.decisaoDoTake(take) }, function (patch) {
        var decisao = F.decisaoDoTake(take), k;
        for (k in patch) { if (patch.hasOwnProperty(k)) { decisao[k] = patch[k]; } }
        var novo = JSON.parse(JSON.stringify(manifesto));
        novo.takes[bloco.iTake] = F.aplicarDecisao(take, decisao);
        aplicarMudanca(novo);
      });
    }
    var el = h("div", "fala-texto");
    var palavras = take.palavras || [], pausas = take.pausas || [];
    var eventos = F.eventosDoTake(take), i;
    /* Cada chamada recebe `ev` por parâmetro: os handlers ES5 não capturam o
       último índice do laço/forEach por engano. */
    function adicionarEvento(ev) {
      var botao;
      if (ev.tipo === "w") {
        var w = palavras[ev.i] || {};
        botao = elementoTexto("button", "fala-palavra" + (w.fora ? " fora" : "") +
          (w.vicio ? " vicio" : ""), texto(w.word).replace(/^\s+|\s+$/g, ""));
        botao.type = "button";
        botao.addEventListener("click", function () {
          aplicarMudanca(F.alternarPalavraFora(manifesto, bloco.iTake, ev.i));
        });
      } else {
        var pausa = pausas[ev.i] || {}, dur = numero(pausa.dur,
          numero(pausa.end, 0) - numero(pausa.start, 0));
        botao = elementoTexto("button", "fala-pausa" + (pausa.cortada ? " cortada" : ""),
          "∿ " + Math.max(0, dur).toFixed(1).replace(".", ",") + "s");
        botao.type = "button";
        botao.title = "clique corta esta pausa · clique de novo desfaz";
        botao.addEventListener("click", function () {
          aplicarMudanca(F.alternarPausaCortada(manifesto, bloco.iTake, ev.i));
        });
      }
      el.appendChild(botao); el.appendChild(document.createTextNode(" "));
    }
    for (i = 0; i < eventos.length; i++) { adicionarEvento(eventos[i]); }
    return el;
  }

  function cabecalhoGrupo(grupo) {
    var titulo = h("h3", "fala-grupo-titulo"), tipo = grupo.midia === "audio" ? "audio" : "video";
    titulo.appendChild(elementoTexto("span", "fala-fonte-tipo " + tipo,
      tipo === "audio" ? "ÁUDIO" : "VÍDEO"));
    titulo.appendChild(elementoTexto("span", "fala-grupo-arquivo", grupo.arquivo));
    titulo.appendChild(elementoTexto("span", "fala-grupo-conta", grupo.blocos.length +
      (grupo.blocos.length === 1 ? " bloco" : " blocos")));
    return titulo;
  }

  function pessoasDo(estado) {
    var vistos = {}, out = [], i, b;
    for (i = 0; i < estado.blocos.length; i++) {
      b = estado.blocos[i];
      if (vistos[b.pessoaId]) { continue; }
      vistos[b.pessoaId] = true;
      out.push({ id: b.pessoaId, nome: b.pessoa + " · " + b.arquivo });
    }
    return out;
  }

  function render(host) {
    pararAudio(); host.innerHTML = ""; raizAtual = h("div", "fala-v5"); host.appendChild(raizAtual);
    /* Lazy VAD acontece em lerManifesto, antes de criarEstado copiar os takes. */
    /* Guardar se o manifesto EXISTIA separa duas causas de tela vazia que
       viviam na mesma frase: "ainda não transcrevi" x "transcrevi e não tinha
       voz nenhuma nos arquivos". */
    var manifestoLido = lerManifesto();
    var jaTranscrito = !!manifestoLido;
    var manifesto = manifestoLido || {}, estado = aplicarRelinks(F.criarEstado(manifesto));
    if (manifesto.livro) {
      (function () {
        var i, b;
        for (i = 0; i < estado.blocos.length; i++) {
          b = estado.blocos[i];
          if ((manifesto.takes[b.iTake] || {}).escolhido && F.runsDoBloco(manifesto.takes[b.iTake]).length) {
            estado.escolhidos.push(b.id);
          }
        }
      })();
    }
    var fontes = lerFontes(manifesto);
    var topo = h("div", "fala-topo");
    topo.appendChild(h("div", "fala-titulo", "Transcrição completa"));
    topo.appendChild(h("div", "fala-apoio", "Leia para achar, ouça para decidir. Silêncios aparados."));
    raizAtual.appendChild(topo);

    var fontesBox = h("section", "fala-fontes");
    fontesBox.appendChild(h("div", "fala-secao", "Arquivos marcados como fala"));
    var acoesFonte = h("div", "fala-acoes");
    var add = ui.botao("+ Arquivos", { familia: "tea", cta: true, onClick: function () {
      escolherArquivos(function (novos) {
        var antigas = fontes.slice(0); fontes = salvarFontes(fontes.concat(novos), antigas); pintarFontes();
      });
    } });
    // O nome do motivo viaja com a fotografia da sequência e volta pro editor
    // quando o painel precisa perguntar em qual timeline trabalhar. «Montar ▸
    // Fala» é uma tela que não existe mais desde o cutover F6.
    var timeline = ui.botao("Usar seleção da timeline", { classe: "sec", onClick: function () {
      timeline.disabled = true;
      VIBE.sequenceContext.capturar("Produzir ▸ Fala").then(function (ctx) {
        return ponte.evalJsx("editarDumpTimeline", [ctx.sequenceID]);
      }).then(function (raw) {
        var dump = ponte.jsonDe(raw) || {}, escolhidos = [], i, item;
        var todos = (dump.video || []).concat(dump.audio || []);
        for (i = 0; i < todos.length; i++) {
          item = todos[i]; if (item.selecionado && item.path) { escolhidos.push(item.path); }
        }
        escolhidos = unico(escolhidos);
        if (!escolhidos.length) { throw new Error("Selecione pelo menos um clipe com mídia na timeline."); }
        var antigas = fontes.slice(0); fontes = salvarFontes(fontes.concat(escolhidos), antigas); pintarFontes();
        ui.toast(escolhidos.length + (escolhidos.length === 1 ? " arquivo marcado como fala." : " arquivos marcados como fala."), "ok");
      }).catch(function (e) { ui.toast(erroLeigo(e), "info"); })
        .then(function () { timeline.disabled = false; });
    } });
    acoesFonte.appendChild(add); acoesFonte.appendChild(timeline); fontesBox.appendChild(acoesFonte);
    var listaFontes = h("div", "fala-fontes-lista"); fontesBox.appendChild(listaFontes);
    var transcrever = ui.botao("Transcrever arquivos", { familia: "tea", cta: true });
    fontesBox.appendChild(transcrever);
    fontesBox.appendChild(h("div", "fala-custo", "Aceita vídeo e áudio (narração, voz gravada). Pode levar vários minutos — os arquivos originais não mudam."));
    raizAtual.appendChild(fontesBox);

    function pintarFontes() {
      listaFontes.innerHTML = "";
      var vazioFontes = VIBE.falaVazio.decidirFontes({
        fontes: fontes.length, blocos: estado.blocos.length });
      if (vazioFontes) {
        listaFontes.appendChild(elementoTexto("div", "fala-vazio", vazioFontes.texto));
      }
      fontes.forEach(function (p) {
        var linha = h("div", "fala-fonte-linha");
        // aqui a fonte ainda é só um caminho (o src do manifesto só existe
        // depois de transcrever), então quem decide o selo é a extensão.
        var tipo = F.tipoDeMidia(p);
        linha.appendChild(elementoTexto("span", "fala-fonte-tipo " + tipo,
          tipo === "audio" ? "ÁUDIO" : "VÍDEO"));
        linha.appendChild(elementoTexto("span", "fala-fonte-nome", F.basename(p)));
        var tirar = ui.botao("✕", { classe: "sec btn-mini fala-fonte-x", onClick: function () {
          var antigas = fontes.slice(0);
          fontes = salvarFontes(fontes.filter(function (x) { return x !== p; }), antigas);
          pintarFontes();
        } });
        tirar.title = "Remover";
        linha.appendChild(tirar);
        listaFontes.appendChild(linha);
      });
      transcrever.disabled = !fontes.length;
      transcrever.querySelector("span").textContent = fontes.length
        ? "Transcrever " + fontes.length + (fontes.length === 1 ? " arquivo" : " arquivos")
        : "Transcrever arquivos";
    }

    var status = h("div", "fala-status", ""); raizAtual.appendChild(status);
    transcrever.addEventListener("click", function () {
      if (!fontes.length || transcrever.disabled) { return; }
      transcrever.disabled = true; status.textContent = "Preparando a transcrição…";
      VIBE.sequenceContext.capturar("Transcrever fala").then(function (ctx) {
        var entrada = F.manifestoDeArquivos(fontes, ctx);
        if (!VIBE.fluxoFala || !VIBE.fluxoFala.transcreverCompleta) {
          throw new Error("A transcrição de fala não carregou. Reabra o painel.");
        }
        return VIBE.fluxoFala.transcreverCompleta(entrada, function (feito, total, etapa) {
          status.textContent = etapa || ("Transcrevendo " + feito + " de " + total + "…");
        });
      }).then(function () {
        status.textContent = "Transcrição pronta. Tudo aparece abaixo.";
        ui.toast("Transcrição pronta: " + fontes.length + (fontes.length === 1 ? " arquivo." : " arquivos."), "ok");
        render(host);
      }).catch(function (e) {
        transcrever.disabled = false; status.textContent = erroLeigo(e); ui.toast(erroLeigo(e), "erro");
      });
    });
    pintarFontes();

    var busca = document.createElement("input");
    busca.type = "search"; busca.className = "fx-input fala-busca";
    busca.placeholder = "Buscar palavra ou frase…";
    raizAtual.appendChild(busca);
    var filtros = h("div", "fala-filtros"); raizAtual.appendChild(filtros);
    var pessoas = pessoasDo(estado), pessoaIndice = 0;
    var duracoes = [
      { id: "qualquer", nome: "Duração: qualquer" }, { id: "curta", nome: "Duração: até 10s" },
      { id: "media", nome: "Duração: 10–30s" }, { id: "longa", nome: "Duração: mais de 30s" }
    ], duracaoIndice = 0;
    var pessoa = ui.botao("Pessoa: todas", { classe: "sec fala-chip" });
    var duracao = ui.botao("Duração: qualquer", { classe: "sec fala-chip" });
    var ia = ui.botao("Sugestão IA: desligada", { classe: "sec fala-chip" });
    filtros.appendChild(pessoa); filtros.appendChild(duracao); filtros.appendChild(ia);
    var resultado = h("div", "fala-resultados"); raizAtual.appendChild(resultado);
    var escolhidosBox = h("div", "fala-escolhidos"); raizAtual.appendChild(escolhidosBox);

    function estaEscolhido(id) { return estado.escolhidos.indexOf(id) >= 0; }
    function aplicarMudanca(novoManifesto) {
      if (manifesto.livro) {
        /* B3: o manifesto em RAM é a projeção SINTÉTICA do livro — gravá-lo por
           salvarManifesto destruiria o DECUPADO_FALA_manifest.json real. Sem
           livro na hora da escrita: falha em voz alta, arquivo intacto. */
        var l = livro(), ok = false;
        try { ok = !!l && gravarNoLivro(l, manifesto, novoManifesto); } catch (eL) { ok = false; }
        if (!ok) {
          ui.toast("Não consegui gravar a edição no livro de falas. Reabra a aba Takes › FALAS e tente de novo — a transcrição no disco não foi tocada.", "erro");
          return;
        }
      } else if (!salvarManifesto(novoManifesto)) {
        ui.toast("Não consegui gravar a edição da fala no manifesto.", "erro");
        return;
      }
      manifesto = novoManifesto;
      estado = aplicarRelinks(F.reconciliarEstado(estado, manifesto));
      pintarResultados(); pintarEscolhidos();
    }
    function cardBloco(bloco) {
      var card = h("article", "fala-bloco" + (estaEscolhido(bloco.id) ? " escolhido" : ""));
      var take = (manifesto.takes || [])[bloco.iTake] || {};
      var dCheia = bloco.duracao, dReal = F.duracaoAposCortes(take);
      var metaTxt = bloco.pessoa + " · " + (Math.abs(dReal - dCheia) < 0.05
        ? fmtDur(dCheia) : fmtDur(dCheia) + " → " + fmtDur(dReal));
      var meta = elementoTexto("div", "fala-meta", metaTxt);
      if (bloco.sugestaoIA) { meta.appendChild(h("span", "fala-ia", "Sugestão IA")); }
      card.appendChild(meta); card.appendChild(bloco.palavras && bloco.palavras.length
        ? textoRiscavel(manifesto, bloco, aplicarMudanca)
        : textoComDestaque(bloco.texto, estado.filtro.busca));
      var acoes = h("div", "fala-acoes"), play = ui.botao("Ouvir", { classe: "sec btn-mini" });
      play.addEventListener("click", function () { ouvir(bloco, play, take); });
      var escolher = ui.botao(estaEscolhido(bloco.id) ? "Escolhido ✓" : "Escolher", {
        familia: "tea", classe: "btn-mini", onClick: function () {
          estado = F.alternarEscolhido(estado, bloco.id); pintarResultados(); pintarEscolhidos();
          var l = manifesto.livro ? livro() : null;
          if (l && take.trecho_id) {
            try { l.decidir(take.trecho_id, { escolhido: estaEscolhido(bloco.id) }, { "in": take["in"], out: take.out, texto: take.texto }); } catch (eL) {}
          }
        }
      });
      escolher.disabled = !F.runsDoBloco(take).length;
      if (escolher.disabled) { escolher.title = "Este bloco ficou sem fala depois dos riscos."; }
      var respiros = ui.botao("tirar respiros", { classe: "sec btn-mini", onClick: function () {
        var pausas = take.pausas || [], todas = pausas.length > 0, i;
        for (i = 0; i < pausas.length; i++) {
          if (!pausas[i].cortada) { todas = false; break; }
        }
        aplicarMudanca(F.cortarRespiros(manifesto, bloco.iTake, !todas));
      } });
      var vicios = ui.botao("tirar vícios", { classe: "sec btn-mini", onClick: function () {
        var palavras = take.palavras || [], algum = false, i;
        for (i = 0; i < palavras.length; i++) {
          if (palavras[i].vicio && !palavras[i].fora) { algum = true; break; }
        }
        aplicarMudanca(F.riscarVicios(manifesto, bloco.iTake, algum));
      } });
      respiros.disabled = !(take.pausas || []).length;
      vicios.disabled = !(take.palavras || []).some(function (w) { return w.vicio; });
      acoes.appendChild(play); acoes.appendChild(escolher);
      acoes.appendChild(respiros); acoes.appendChild(vicios); card.appendChild(acoes);
      return card;
    }
    /* Os filtros ligados AGORA, com o nome que o editor vê no chip. Sem isso a
       tela vazia culpava "estes filtros" mesmo quando nenhum estava ligado. */
    function rotulosFiltrosLigados() {
      var out = [];
      var termo = String(busca.value || "").replace(/^\s+|\s+$/g, "");
      if (termo) { out.push("busca: «" + termo + "»"); }
      if (pessoaIndice > 0 && pessoas[pessoaIndice - 1]) { out.push(pessoas[pessoaIndice - 1].nome); }
      if (duracaoIndice > 0) { out.push(duracoes[duracaoIndice].nome); }
      if (estado.filtro.ia) { out.push("Sugestão IA: ligada"); }
      return out;
    }
    /* O mesmo gesto que o botão do vazio oferece: desliga os quatro filtros e
       repinta. Só existe porque resolve em um clique. */
    function limparFiltrosDaFala() {
      busca.value = ""; estado.filtro.busca = "";
      pessoaIndice = 0; estado.filtro.pessoa = "todas";
      pessoa.querySelector("span").textContent = "Pessoa: todas";
      pessoa.classList.remove("on");
      duracaoIndice = 0; estado.filtro.duracao = duracoes[0].id;
      duracao.querySelector("span").textContent = duracoes[0].nome;
      duracao.classList.remove("on");
      estado.filtro.ia = false;
      ia.querySelector("span").textContent = "Sugestão IA: desligada";
      ia.classList.remove("on");
      pintarResultados();
    }
    function blocoVazio(decisao) {
      var caixa = h("div", "fala-vazio");
      caixa.appendChild(elementoTexto("div", "fala-vazio-txt", decisao.texto));
      if (decisao.limpar) {
        caixa.appendChild(ui.botao("Limpar os filtros", {
          classe: "sec btn-mini fala-vazio-limpar",
          onClick: function () { limparFiltrosDaFala(); }
        }));
      }
      return caixa;
    }
    function pintarResultados() {
      resultado.innerHTML = "";
      var visiveis = F.filtrar(estado), grupos = F.agrupar(visiveis);
      var decisao = VIBE.falaVazio.decidirBlocos({
        visiveis: visiveis.length, blocos: estado.blocos.length,
        fontes: fontes.length, transcrito: jaTranscrito,
        filtros: rotulosFiltrosLigados() });
      if (decisao) { resultado.appendChild(blocoVazio(decisao)); return; }
      grupos.forEach(function (grupo) {
        var sec = h("section", "fala-grupo");
        sec.appendChild(cabecalhoGrupo(grupo));
        grupo.blocos.forEach(function (bloco) { sec.appendChild(cardBloco(bloco)); });
        resultado.appendChild(sec);
      });
    }
    function pintarEscolhidos() {
      escolhidosBox.innerHTML = "";
      var porId = {}, dur = 0, i, b;
      estado.blocos.forEach(function (x) { porId[x.id] = x; });
      for (i = 0; i < estado.escolhidos.length; i++) {
        b = porId[estado.escolhidos[i]];
        if (b) { dur += F.duracaoAposCortes((manifesto.takes || [])[b.iTake] || {}); }
      }
      escolhidosBox.appendChild(h("div", "fala-escolhidos-conta", estado.escolhidos.length +
        (estado.escolhidos.length === 1 ? " bloco" : " blocos") + " · " + fmtDur(dur)));
      /* O aviso mora no RÓTULO (R10 da spec da aba Produzir): editarInserirFalas
         usa insertClip com ripple, então o que estava depois do playhead ANDA
         PRA FRENTE. Prometer só "inserir" escondia isso até o Ctrl+Z. */
      var inserir = ui.botao("inserir agora ⚠ abre espaço", { familia: "tea", cta: true });
      /* B2 (modelo consolidado §1.1): a fala só entra na sequência de trabalho.
         Sem a porta do pacote ST o botão nasce desligado com a frase da aba nova. */
      var ST = VIBE.sequenciaTrabalho;
      var portaST = !!(ST && typeof ST.ehST === "function" && typeof ST.ehDecupagem === "function");
      inserir.disabled = !estado.escolhidos.length || !portaST; escolhidosBox.appendChild(inserir);
      if (!portaST) { escolhidosBox.appendChild(elementoTexto("div", "fala-escolhidos-frase", FRASE_SEM_ST)); }
      function localizarArquivoDaFalha(mensagem) {
        var achou = /caminho conferido:\s*(.+?)(?:\s+·|$)/i.exec(String(mensagem || ""));
        var antigo = caminho(achou && achou[1]);
        ui.modal({
          titulo: "Mídia da fala",
          corpo: "O caminho conferido foi " + (antigo || "o endereço salvo") +
            ". Mostre onde este arquivo está agora.",
          ok: "Localizar arquivo",
          cancelar: "Agora não",
          familia: "tea",
          aoOk: function () {
            escolherArquivos(function (arquivos) {
              var novo = caminho(arquivos && arquivos[0]), alterados = 0, i;
              for (i = 0; i < estado.blocos.length; i++) {
                if (canon(estado.blocos[i].path) === canon(antigo)) {
                  estado.blocos[i].path = novo;
                  estado.blocos[i].arquivo = F.basename(novo);
                  alterados++;
                }
              }
              if (!alterados) {
                ui.toast("Não consegui ligar o arquivo escolhido ao bloco recusado.", "erro");
                inserir.disabled = false;
                return;
              }
              salvarRelink(antigo, novo);
              var fontesAntes = fontes.slice(0);
              fontes = fontes.map(function (p) { return canon(p) === canon(antigo) ? novo : p; });
              fontes = salvarFontes(fontes, fontesAntes);
              pintarFontes();
              inserirBlocos();
            });
          },
          aoCancelar: function () { inserir.disabled = false; }
        });
      }
      function inserirBlocos() {
        inserir.disabled = true;
        VIBE.sequenceContext.capturar("Inserir fala no playhead").then(function (ctx) {
          if (!portaST) { throw new Error(FRASE_SEM_ST); }
          if (ST.ehDecupagem(ctx)) {
            throw new Error("Esta é uma sequência de decupagem («" + texto(ctx.nome) + "») — as falas só entram na sequência de trabalho.");
          }
          if (!ST.ehST(ctx.sequenceID)) { throw new Error(FRASE_SEM_ST); }
          var plano = F.planoInsercao(estado, ctx.playhead_s);
          if (!plano.length) { throw new Error("Nenhum bloco válido foi escolhido."); }
          return ponte.evalJsx("editarInserirFalas", [JSON.stringify(plano), ctx.sequenceID])
            .then(function (raw) { return { resposta: ponte.jsonDe(raw), total: plano.length }; });
        }).then(function (feito) {
          var r = feito.resposta || {}, total = Number(r.total), inseridos = Number(r.inseridos);
          var jaInseridos = Number(r.jaInseridos), falharam = Number(r.falharam);
          var numeros = [total, inseridos, jaInseridos, falharam], i;
          for (i = 0; i < numeros.length; i++) {
            if (!isFinite(numeros[i]) || numeros[i] < 0 || Math.floor(numeros[i]) !== numeros[i]) {
              throw new Error("O Premiere não confirmou quantos blocos entraram.");
            }
          }
          if (Number(r.schema) !== 1 || total !== feito.total ||
              inseridos + jaInseridos + falharam !== total) {
            throw new Error("A confirmação da timeline não bate com os blocos escolhidos.");
          }
          var n = inseridos + jaInseridos, singular = feito.total === 1;
          var detalheFalha = r.falhas && r.falhas[0] && r.falhas[0].motivo
            ? " · " + String(r.falhas[0].motivo) : "";
          ui.toast((n === 1 ? "Entrou " : "Entraram ") + n + " de " + feito.total +
            (singular ? " bloco" : " blocos") + " no playhead" +
            (jaInseridos ? " · " + jaInseridos + (jaInseridos === 1
              ? " já estava lá, sem duplicar" : " já estavam lá, sem duplicar") : "") +
            (falharam ? " · " + falharam + (falharam === 1 ? " falhou" : " falharam") : "") +
            detalheFalha + "." + (inseridos ? " Ctrl+Z desfaz." : ""),
            n === feito.total ? "ok" : "info");
          if (n === feito.total) { estado.escolhidos = []; pintarResultados(); pintarEscolhidos(); }
          else { inserir.disabled = false; }
        }).catch(function (e) {
          var mensagem = erroLeigo(e);
          if (/mídia não encontrada|caminho conferido/i.test(mensagem)) {
            localizarArquivoDaFalha(mensagem);
            return;
          }
          inserir.disabled = false;
          ui.toast(mensagem, "erro");
        });
      }
      inserir.addEventListener("click", inserirBlocos);
    }

    busca.addEventListener("input", function () { estado.filtro.busca = busca.value; pintarResultados(); });
    pessoa.addEventListener("click", function () {
      pessoaIndice = (pessoaIndice + 1) % (pessoas.length + 1);
      estado.filtro.pessoa = pessoaIndice ? pessoas[pessoaIndice - 1].id : "todas";
      pessoa.querySelector("span").textContent = pessoaIndice ? pessoas[pessoaIndice - 1].nome : "Pessoa: todas";
      pessoa.classList.toggle("on", pessoaIndice > 0);
      pintarResultados();
    });
    duracao.addEventListener("click", function () {
      duracaoIndice = (duracaoIndice + 1) % duracoes.length;
      estado.filtro.duracao = duracoes[duracaoIndice].id;
      duracao.querySelector("span").textContent = duracoes[duracaoIndice].nome;
      duracao.classList.toggle("on", duracaoIndice > 0);
      pintarResultados();
    });
    ia.addEventListener("click", function () {
      estado.filtro.ia = !estado.filtro.ia;
      ia.querySelector("span").textContent = estado.filtro.ia ? "Sugestão IA: ligada" : "Sugestão IA: desligada";
      ia.classList.toggle("on", estado.filtro.ia); pintarResultados();
    });
    pintarResultados(); pintarEscolhidos();
  }

  VIBE.falaUI = { render: render, pararAudio: pararAudio,
    _salvarManifesto: salvarManifesto, _lerManifesto: lerManifesto,
    _textoRiscavel: textoRiscavel, _cabecalhoGrupo: cabecalhoGrupo };
})();
