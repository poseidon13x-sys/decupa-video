/* previa.js — prévia REAL dos cortes do Diretor (spec 2026-07-17).
   Lê o que o diretor.py JÁ escreve (RASCUNHO_A_clips.json + _efeitos.json) e
   projeta os cortes na waveform em modo conferência: ticks, rajadas, cortes
   com efeito, drops, 1ª batida e luzinha por corte. Núcleo puro testado em
   brain/tests/test_previa_js.py. O desenho degrada sem bloquear; a contagem de
   um plano por markers, porém, é um portão de verdade antes de oferecer montar. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // segundos frame-exatos (f/fps, contrato do Diretor) -> frame inteiro
  function _frameDe(s, fps) { return Math.round(Number(s) * fps); }

  function _listaEfeitos(fx) {
    if (fx instanceof Array) { return fx; }
    if (fx && fx.efeitos instanceof Array) { return fx.efeitos; }
    return [];
  }

  function _frameDoEfeito(e, fps) {
    if (!e || e.ativo === false) { return null; }   // partitura desmarcada não conta
    if (typeof e.start_f === "number") { return Math.round(e.start_f); }
    if (e.alvo && typeof e.alvo.start === "number") { return _frameDe(e.alvo.start, fps); }
    if (typeof e.t_timeline_s === "number") { return _frameDe(e.t_timeline_s, fps); }
    if (typeof e.t === "number") { return _frameDe(e.t, fps); }
    return null;
  }

  // clips do RASCUNHO_*_clips.json + efeitos do _efeitos.json -> lista ordenada
  // de cortes na régua da TIMELINE (frames), dedup por frame de início
  // (institucional tem 2+ tracks; cada início conta UMA vez).
  // Aceita os dois formatos de clip: frames explícitos (_start_f/_dur_f) ou o
  // formato REAL em segundos (start/in/out; end/dur_timeline_s no criativo).
  function cortesDoPlano(clipsJson, efeitosJson) {
    var dados = clipsJson || {};
    var fps = Number(dados.fps) > 0 ? Number(dados.fps) : 30;
    var lista = (dados.clips instanceof Array) ? dados.clips : [];
    var itens = [], i, c, item;
    for (i = 0; i < lista.length; i++) {
      c = lista[i];
      if (!c) { continue; }
      item = { track: Number(c.track) || 0, aparado: false };
      if (typeof c._start_f === "number") {
        item.start_f = Math.round(c._start_f);
        item.dur_f = (typeof c._dur_f === "number") ? Math.round(c._dur_f) : 1;
      } else if (typeof c.start === "number") {
        item.start_f = _frameDe(c.start, fps);
        if (typeof c.dur_timeline_s === "number") {
          item.dur_f = Math.round(c.dur_timeline_s * fps);
        } else if (typeof c.end === "number") {
          item.dur_f = Math.round((c.end - c.start) * fps);
        } else {
          // motor clássico: só in/out — o out pode ter overshoot +2 (aparado abaixo)
          item.dur_f = Math.round((Number(c.out) - Number(c["in"])) * fps);
          item.aparado = true;
        }
      } else { continue; }
      if (!(item.dur_f >= 1)) { item.dur_f = 1; }
      itens.push(item);
    }
    // apara o overshoot anti-microgap do motor clássico: na timeline real o
    // overwrite seguinte apara a sobra — aqui a régua é o próximo start da track.
    itens.sort(function (a, b) { return (a.track - b.track) || (a.start_f - b.start_f); });
    for (i = 0; i + 1 < itens.length; i++) {
      if (itens[i].aparado && itens[i + 1].track === itens[i].track &&
          itens[i + 1].start_f > itens[i].start_f &&
          itens[i].start_f + itens[i].dur_f > itens[i + 1].start_f) {
        itens[i].dur_f = itens[i + 1].start_f - itens[i].start_f;
      }
    }
    itens.sort(function (a, b) { return a.start_f - b.start_f; });
    var vistos = {}, out = [];
    for (i = 0; i < itens.length; i++) {
      if (vistos[itens[i].start_f]) { continue; }
      vistos[itens[i].start_f] = true;
      out.push({ start_f: itens[i].start_f, dur_f: itens[i].dur_f, efeito: false });
    }
    // casa cada efeito com o corte de frame mais próximo (tolerância ±1)
    var fxLista = _listaEfeitos(efeitosJson), k, f, melhor, dist, d;
    for (i = 0; i < fxLista.length; i++) {
      f = _frameDoEfeito(fxLista[i], fps);
      if (f == null) { continue; }
      melhor = null; dist = 2;
      for (k = 0; k < out.length; k++) {
        d = Math.abs(out[k].start_f - f);
        if (d < dist) { dist = d; melhor = out[k]; }
      }
      if (melhor) { melhor.efeito = true; }
    }
    return out;
  }

  function validarPlanoMarkers(clipsJson, marcadores) {
    marcadores = Math.max(0, Math.round(Number(marcadores) || 0));
    var esperados = Math.max(0, marcadores - 1);
    var encontrados = cortesDoPlano(clipsJson, null).length;
    // WP5f (F4/F12): vão que o motor declarou VAZIO é espaço respeitado (ficou
    // sem corte de propósito, anunciado) — conta como conferido. Sem balanco
    // no JSON a régua é a de sempre.
    var balanco = clipsJson && clipsJson.balanco;
    var vazios = balanco && Array.isArray(balanco.vaos_vazios) ? balanco.vaos_vazios.length : 0;
    var ok = encontrados + vazios === esperados;
    return { ok: ok, marcadores: marcadores, esperados: esperados,
      encontrados: encontrados, mensagem: ok ? "" :
        "O plano trouxe " + encontrados + " cortes, mas seus " + marcadores +
        " markers abrem " + esperados + " espaços. Não ofereci montar. " +
        "Releia os markers e gere a ideia novamente." };
  }

  // runs de cortes CONSECUTIVOS com dur_f <= 3 e comprimento >= 3 viram
  // {tipo:"rajada", t0_f, t1_f, n, fx}; o resto vira {tipo:"corte"|"efeito", t_f}
  function agruparRajadas(cortes) {
    var out = [], run = [], i;
    function solto(c) { return { tipo: c.efeito ? "efeito" : "corte", t_f: c.start_f }; }
    function despejar() {
      if (run.length >= 3) {
        var ult = run[run.length - 1], fx = 0, k;
        for (k = 0; k < run.length; k++) { if (run[k].efeito) { fx++; } }
        out.push({ tipo: "rajada", t0_f: run[0].start_f,
                   t1_f: ult.start_f + ult.dur_f, n: run.length, fx: fx });
      } else {
        for (var j = 0; j < run.length; j++) { out.push(solto(run[j])); }
      }
      run = [];
    }
    var lista = (cortes || []).slice().sort(function (a, b) { return a.start_f - b.start_f; });
    for (i = 0; i < lista.length; i++) {
      if (lista[i].dur_f <= 3) { run.push(lista[i]); }
      else { despejar(); out.push(solto(lista[i])); }
    }
    despejar();
    return out;
  }

  // recorta e converte pro arquivo de música de UMA camada:
  // t_arq = f/fps − offset; mantém só 0 <= t_arq <= dur_s
  function cortesDeMarkers(camada) {
    var brutos = camada && camada.tipoGrade === "markers" && Array.isArray(camada.cutTimes) ?
      camada.cutTimes : [];
    var out = [], i, t;
    for (i = 0; i < brutos.length; i++) {
      t = Number(brutos[i]);
      if (isFinite(t) && t >= 0) { out.push(t); }
    }
    out.sort(function (a, b) { return a - b; });
    return out.length >= 2 ? out : [];
  }
  function blocoDaCamada(itens, fps, camada) {
    camada = camada || {};
    var mus = camada.musica || {};
    var off = Number(mus.offset_timeline) || 0;
    var offMusica = off;
    var durS = Number(mus.dur_s) > 0 ? Number(mus.dur_s) : 0;
    // Grade de MARKERS: a régua é a da TIMELINE (a onda vem de trilhaTimeline),
    // não o relógio do arquivo de música. A camada pode ter herdado
    // musica.offset_timeline e, com ele, todo corte caía fora da janela —
    // a prévia da gravação de 25/08 dizia "0 cortes" com 20 clipes no plano.
    var marcadores = cortesDeMarkers(camada);
    if (marcadores.length) {
      off = 0;
      durS = Number((camada.trilhaTimeline || {}).dur_s) > 0 ?
        Number(camada.trilhaTimeline.dur_s) : marcadores[marcadores.length - 1];
    }
    var out = [], stats = { cortes: 0, rajadas: 0, efeitos: 0 }, i, item, t, t1;
    fps = Number(fps) > 0 ? Number(fps) : 30;
    for (i = 0; i < (itens || []).length; i++) {
      item = itens[i];
      if (!item) { continue; }
      t = ((item.tipo === "rajada" ? item.t0_f : item.t_f) / fps) - off;
      if (t < 0 || (durS > 0 && t > durS)) { continue; }
      if (item.tipo === "rajada") {
        t1 = (item.t1_f / fps) - off;
        if (durS > 0 && t1 > durS) { t1 = durS; }
        out.push({ t: t, tipo: "rajada", t1: t1, n: Number(item.n) || 0 });
        stats.rajadas++;
        stats.cortes += Number(item.n) || 0;
        stats.efeitos += Number(item.fx) || 0;
      } else {
        out.push({ t: t, tipo: item.tipo === "efeito" ? "efeito" : "corte" });
        stats.cortes++;
        if (item.tipo === "efeito") { stats.efeitos++; }
      }
    }
    var drops = [], brutos = (mus.drops instanceof Array) ? mus.drops : [], d;
    for (i = 0; i < brutos.length; i++) {
      d = (brutos[i] && typeof brutos[i] === "object") ? Number(brutos[i].t) : Number(brutos[i]);
      // markers: o drop (relógio do arquivo) vai pro relógio da timeline
      if (marcadores.length) { d = d + offMusica; }
      if (isFinite(d) && d >= 0) { drops.push(d); }
    }
    return {
      durS: durS,
      cortes: out,
      drops: drops,
      primeira: marcadores.length ? marcadores[0] : (Number(camada.primeiraBatida) || 0) - off,
      bpm: Number(camada.bpm) || 0,
      markers: marcadores.length > 0,
      nVaos: marcadores.length ? marcadores.length - 1 : 0,
      stats: stats
    };
  }

  // "212 cortes · 14 rajadas · 9 com efeito"
  function resumoLeigo(stats) {
    stats = stats || {};
    var nc = Number(stats.cortes) || 0;
    var nr = Number(stats.rajadas) || 0;
    var ne = Number(stats.efeitos) || 0;
    return nc + (nc === 1 ? " corte" : " cortes") + " · " +
           nr + (nr === 1 ? " rajada" : " rajadas") + " · " +
           ne + " com efeito";
  }

  function estimativaCortes(duracaoS, cpm) {
    var dur = Math.max(0, Number(duracaoS) || 0);
    var densidade = Math.max(0, Number(cpm) || 0);
    if (!(dur > 0) || !(densidade > 0)) { return 0; }
    return Math.max(1, Math.round(dur * densidade / 60));
  }
  function rotuloEstimativa(duracaoS, cpm) {
    return "este vídeo terá aproximadamente " + estimativaCortes(duracaoS, cpm) +
      " cortes/takes";
  }
  function hashTexto(s) {
    s = String(s || "");
    var h = 2166136261, i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    return h >>> 0;
  }

  // Desenho instantâneo, sem ler takes e sem chamar Python. Ele só projeta a
  // densidade sobre as regiões reais da Grade. A variação determinística da
  // receita deixa claro que a escolha mudou, sem fingir que isto é o plano final.
  function simularReceita(dados) {
    dados = dados || {};
    var regioes = dados.regioes instanceof Array ? dados.regioes : [];
    var cutOrigin = dados.cutOrigin === "markers" ? "markers" : "musica";
    var cpm = Math.max(0, Number(dados.cpm) || 0);
    var recipeKey = String(dados.recipeKey || "regras");
    var assinatura = hashTexto(recipeKey + "|" + String(dados.narrative || "") +
      "|" + String(dados.rhythm || "") + "|" + String(dados.cutPosition || ""));
    var blocos = [], duracaoS = 0, acumulada = 0, cortesAntes = 0, marcadores = 0, i, j;
    for (i = 0; i < regioes.length; i++) {
      var reg = regioes[i] || {}, inicio = Number(reg.inicio) || 0;
      var fim = Number(reg.fim) || 0, dur = Math.max(0, fim - inicio);
      acumulada += dur;
      var cam = reg.cam || {}, mus = cam.musica || {};
      var offset = Number(mus.offset_timeline) || 0;
      if (cutOrigin === "markers" && reg.markers) {
        var tempos = (cam.cutTimes instanceof Array ? cam.cutTimes : []).map(function (t) {
          return Number(t);
        }).filter(function (t) { return isFinite(t) && t >= inicio && t <= fim; })
          .sort(function (a, b) { return a - b; });
        var cortesMarkers = tempos.map(function (t) {
          return { t: Math.max(0, t - offset), tipo: "corte" };
        });
        marcadores += tempos.length;
        duracaoS += dur;
        blocos.push({ inicio: inicio, fim: fim, duracaoS: dur,
          cortesEstimados: Math.max(0, tempos.length - 1), marcadores: tempos.length,
          sourceIn: Math.max(0, inicio - offset), sourceOut: Math.max(0, fim - offset),
          cortes: cortesMarkers, cam: cam });
        continue;
      }
      var cortesAteAqui = estimativaCortes(acumulada, cpm);
      var n = Math.max(0, cortesAteAqui - cortesAntes), cortes = [];
      cortesAntes = cortesAteAqui; duracaoS += dur;
      var passo = n > 0 ? dur / n : 0;
      for (j = 0; j < n; j++) {
        var onda = (((j + (assinatura % 11)) % 5) - 2) * 0.06;
        var local = (j + 0.5 + onda) * passo;
        local = Math.max(0, Math.min(Math.max(0, dur - 0.001), local));
        var tempoArquivo = inicio + local - offset;
        cortes.push({
          t: Math.max(0, tempoArquivo),
          tipo: ((j + assinatura) % 9 === 0 && recipeKey !== "regras") ? "rajada" : "corte"
        });
      }
      blocos.push({
        inicio: inicio, fim: fim, duracaoS: dur, cortesEstimados: n,
        sourceIn: Math.max(0, inicio - offset), sourceOut: Math.max(0, fim - offset),
        cortes: cortes, cam: cam
      });
    }
    return {
      leve: true, cutOrigin: cutOrigin, recipeKey: recipeKey, cpm: cpm, duracaoS: duracaoS,
      marcadores: marcadores,
      cortesEstimados: cutOrigin === "markers" ? Math.max(0, marcadores - 1) :
        estimativaCortes(duracaoS, cpm), blocos: blocos
    };
  }

  function _caminhoChave(p) {
    return String(p || "").replace(/\\/g, "/").toLowerCase();
  }
  function miniaturasDoPlano(clipsJson, catalogo, limite) {
    var clips = (clipsJson && clipsJson.clips instanceof Array) ? clipsJson.clips.slice(0) : [];
    var refs = catalogo instanceof Array ? catalogo : [];
    var vistos = {}, out = [], max = Math.max(1, Number(limite) || 6), i, j;
    clips.sort(function (a, b) { return (Number(a.start) || 0) - (Number(b.start) || 0); });
    for (i = 0; i < clips.length && out.length < max; i++) {
      var clip = clips[i] || {}, origem = _caminhoChave(clip.orig);
      var fonteIn = Number(clip["in"]), melhor = null, distancia = Infinity;
      for (j = 0; j < refs.length; j++) {
        var ref = refs[j] || {};
        if (!ref.spriteAbs || _caminhoChave(ref.orig) !== origem) { continue; }
        var rin = Number(ref["in"]), rout = Number(ref.out), d = 0;
        if (isFinite(fonteIn) && isFinite(rin) && isFinite(rout)) {
          d = fonteIn < rin ? rin - fonteIn : (fonteIn > rout ? fonteIn - rout : 0);
        }
        if (d < distancia) { distancia = d; melhor = ref; }
      }
      if (!melhor) { continue; }
      var chave = _caminhoChave(melhor.spriteAbs);
      if (vistos[chave]) { continue; }
      vistos[chave] = true;
      out.push({ spriteAbs: String(melhor.spriteAbs), nome: String(melhor.nome || "take"),
        orig: String(clip.orig || ""), start: Number(clip.start) || 0,
        // razão da escolha, quando o motor escreveu uma (o motor legado não
        // escreve: aí fica vazia e a prévia simplesmente não mostra dica)
        motivo: typeof clip.motivo_leigo === "string" ? clip.motivo_leigo : "" });
    }
    return out;
  }

  // frase de dica pro take da prévia. Sem razão conhecida devolve "" — quem
  // desenha não pendura tooltip nenhuma, em vez de mostrar dica vazia.
  function dicaDoTake(item) {
    var motivo = item && typeof item.motivo === "string" ? item.motivo : "";
    motivo = motivo.replace(/^\s+|\s+$/g, "");
    if (!motivo) { return ""; }
    return "Por que o Diretor escolheu este take: " + motivo;
  }

  // ================================================================
  //  DOM da prévia (dentro do modal de confirmação do Diretor)
  // ================================================================
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (txt != null) { e.textContent = txt; }
    return e;
  }
  function urlDeArquivo(p) {
    var u = String(p || "");
    if (u.indexOf("file:") === 0) { return u; }
    return encodeURI("file:///" + u.replace(/\\/g, "/").replace(/^\/+/, ""));
  }
  function fmtT(s) {
    if (!(s >= 0)) { s = 0; }
    var m = Math.floor(s / 60), ss = Math.round(s % 60);
    if (ss === 60) { m++; ss = 0; }
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }

  // leitura fail-soft de JSON local (mesmo caminho XHR file:// do waveform)
  function lerJson(path, cb) {
    var feito = false;
    function uma(d) { if (feito) { return; } feito = true; cb(d); }
    try {
      if (!path) { uma(null); return; }
      var x = new XMLHttpRequest();
      x.open("GET", urlDeArquivo(path), true);
      x.onreadystatechange = function () {
        if (x.readyState !== 4) { return; }
        var d = null;
        try { d = JSON.parse(x.responseText); } catch (eP) {}
        uma(d);
      };
      x.onerror = function () { uma(null); };
      x.send();
    } catch (e) { uma(null); }
  }

  // dados: {camadas: [...], clipsPath, efeitosPath}
  // monta e devolve {el, destruir} — quem chama pendura o el no modal (corpoEl).
  // cb(resumoTexto|null) avisa quando os JSONs chegaram (null = fail-soft).
  function montarPrevia(dados, cb) {
    dados = dados || {};
    cb = cb || function () {};
    var vivo = true, players = [], waves = [];
    var host = el("div", "pv-host");
    var topo = el("div", "pv-topo", "montando a prévia dos cortes…");
    host.appendChild(topo);
    var corpo = el("div", "pv-blocos");
    host.appendChild(corpo);

    function falha() {
      topo.textContent = "não consegui montar a prévia — dá pra montar mesmo assim";
      topo.className = "pv-topo pv-aviso";
      cb(null);
    }

    function criarPlayer(fonte, wv, linha) {
      var btn = el("button", "gd-chip pv-tocar", "tocar");
      btn.type = "button";
      linha.appendChild(btn);
      if (wv && wv.luzEl && wv.luzEl.parentNode) { wv.luzEl.parentNode.removeChild(wv.luzEl); }
      if (wv && wv.luzEl) { linha.appendChild(wv.luzEl); }
      linha.appendChild(el("span", "pv-mini", "a luzinha pisca a cada corte previsto"));
      var p = { audio: null, raf: null, tocando: false, pos: 0 };
      function parar() {
        if (p.raf) { cancelAnimationFrame(p.raf); p.raf = null; }
        if (p.audio) { try { p.audio.pause(); } catch (ePa) {} }
        p.tocando = false;
        btn.textContent = "tocar";
      }
      function tocar() {
        if (p.tocando) { parar(); return; }
        try {
          if (!p.audio) {
            p.audio = new Audio(urlDeArquivo(fonte));
            p.audio.addEventListener("ended", parar);
            p.audio.addEventListener("error", parar);
            if (p.pos > 0) { try { p.audio.currentTime = p.pos; } catch (eSk) {} }
          }
          var pr = p.audio.play();
          if (pr && pr.catch) { pr.catch(function () { parar(); }); }
          p.tocando = true;
          btn.textContent = "pausar";
          var passo = function () {
            if (!vivo || !p.tocando || !p.audio) { return; }
            p.pos = p.audio.currentTime || 0;
            if (wv) { wv.setPlayhead(p.pos); }
            p.raf = requestAnimationFrame(passo);
          };
          p.raf = requestAnimationFrame(passo);
        } catch (eAu) { parar(); }   // sem Audio a prévia continua estática
      }
      btn.addEventListener("click", tocar);
      if (!fonte) { btn.setAttribute("disabled", "1"); }
      if (wv && wv.aoClicar) {
        wv.aoClicar(function (t) {
          p.pos = Math.max(0, Number(t) || 0);
          if (p.audio) { try { p.audio.currentTime = p.pos; } catch (eSe) {} }
          if (wv) { wv.setPlayhead(p.pos); }
        });
      }
      p.parar = parar;
      return p;
    }

    function blocoDom(cam, b) {
      var box = el("div", "pv-bloco");
      box.appendChild(el("div", "pv-rotulo",
        (b.markers
          ? "seus markers · " + b.nVaos + " vão(s)" + (b.durS > 0 ? " · até " + fmtT(b.durS) : "")
          : "grade de " + (b.bpm > 0 ? b.bpm : "?") + " BPM" +
            (b.durS > 0 ? " · música de " + fmtT(b.durS) : "")) +
        " · " + resumoLeigo(b.stats)));
      var wvHost = el("div", "pv-wv-host");
      box.appendChild(wvHost);
      var wv = null;
      try {
        wv = VIBE.waveform.criar(wvHost, {
          durS: b.durS || 0, altura: 64,
          somenteLeitura: true, luzinha: "cortes"
        });
        waves.push(wv);
        if (cam && cam.trilhaTimeline && cam.trilhaTimeline.energia) {
          wv.setEnvelopeTimeline(cam.trilhaTimeline.energia, cam.trilhaTimeline.dur_s);
        } else if (cam && cam.fonteAudio) {
          wv.setPeaksDe(cam.fonteAudio, function () {});
        }
        if (!b.markers) { wv.setGrade(b.bpm, b.primeira); }   // markers: sem grade de batida por cima
        wv.setDrops(b.drops);
        wv.setPrimeira(b.primeira);
        wv.setCortes(b.cortes);
      } catch (eWv) { wv = null; }
      var linha = el("div", "pv-tocar-linha");
      try { players.push(criarPlayer(cam ? cam.fonteAudio : "", wv, linha)); }
      catch (ePl) {}
      box.appendChild(linha);
      return box;
    }

    // Um take em pé deixa a linha da faixa mais alta (pv-vert) e os vizinhos
    // deitados crescem junto — por isso TODOS os filmes já medidos são
    // remedidos a cada sprite que chega, não só o recém-carregado.
    function filmeDaMiniatura(card, url, medidos) {
      var filme = el("div", "pv-filme");
      filme.style.backgroundImage = "url('" + url + "')";
      var geo = VIBE.takesOrientacaoUI;
      if (!geo || typeof Image !== "function") { return filme; }
      function medir(item) {
        var g = geo.geometria(item.dims, item.card.clientWidth, item.card.clientHeight);
        if (!g) { return; }
        item.filme.style.width = g.largura + "px";
        item.filme.style.height = g.altura + "px";
      }
      var sonda = new Image();
      sonda.onload = function () {
        var dims = geo.dimensoesSprite(sonda);
        if (!dims) { return; }
        if (dims.vertical && card.classList) { card.classList.add("pv-vert"); }
        medidos.push({ card: card, filme: filme, dims: dims });
        for (var i = 0; i < medidos.length; i++) { medir(medidos[i]); }
      };
      sonda.src = url;
      return filme;
    }

    function anexarMiniaturas(clipsJson) {
      var itens = miniaturasDoPlano(clipsJson, dados.miniaturas, 6);
      if (!itens.length) { return; }
      var sec = el("div", "pv-miniaturas-wrap");
      sec.appendChild(el("div", "pv-rotulo", "Miniaturas dos takes desta ideia"));
      var faixa = el("div", "pv-miniaturas");
      var comDica = 0, medidos = [];
      for (var i = 0; i < itens.length; i++) {
        var card = el("div", "pv-miniatura");
        // wp11: o sprite vai num filme interno com a geometria da aba Takes —
        // take em pé aparece inteiro (e o card fica mais alto), em vez de
        // esticado na célula 4×3 pintada direto no fundo do card.
        card.appendChild(filmeDaMiniatura(card, urlDeArquivo(itens[i].spriteAbs)
          .replace(/'/g, "%27"), medidos));
        card.appendChild(el("span", null, itens[i].nome));
        var dica = dicaDoTake(itens[i]);
        if (dica) { card.setAttribute("title", dica); comDica++; }
        faixa.appendChild(card);
      }
      sec.appendChild(faixa);
      // a linha só aparece quando há razão pra ler — sem ela, nada de promessa vazia
      if (comDica) {
        sec.appendChild(el("div", "pv-mini",
          "passe o mouse em cada take pra ler por que o Diretor escolheu esse pedaço"));
      }
      corpo.appendChild(sec);
    }

    function montarBlocos(clipsJson, fxJson) {
      var fps = Number(clipsJson.fps) > 0 ? Number(clipsJson.fps) : 30;
      var itens = agruparRajadas(cortesDoPlano(clipsJson, fxJson));
      var cams = (dados.camadas instanceof Array) ? dados.camadas : [];
      var total = { cortes: 0, rajadas: 0, efeitos: 0 }, algum = false, i, b;
      for (i = 0; i < cams.length; i++) {
        b = blocoDaCamada(itens, fps, cams[i]);
        total.cortes += b.stats.cortes;
        total.rajadas += b.stats.rajadas;
        total.efeitos += b.stats.efeitos;
        corpo.appendChild(blocoDom(cams[i], b));
        algum = true;
      }
      if (!algum) { falha(); return; }
      anexarMiniaturas(clipsJson);
      var resumo = resumoLeigo(total);
      topo.textContent = "";
      topo.className = "pv-topo";
      topo.appendChild(el("b", "pv-resumo", resumo));
      var leg = el("span", "pv-leg");
      leg.appendChild(el("span", "pv-leg-corte", "corte"));
      leg.appendChild(el("span", "pv-leg-rajada", "rajada"));
      leg.appendChild(el("span", "pv-leg-efeito", "com efeito"));
      topo.appendChild(leg);
      cb(resumo);
    }

    lerJson(dados.clipsPath, function (clipsJson) {
      if (!vivo) { return; }
      if (!clipsJson || !(clipsJson.clips instanceof Array)) { falha(); return; }
      lerJson(dados.efeitosPath, function (fxJson) {
        if (!vivo) { return; }
        // efeitos ilegíveis não derrubam a prévia — só ficam sem cor própria
        try { montarBlocos(clipsJson, fxJson); } catch (eMb) { falha(); }
      });
    });

    function destruir() {
      vivo = false;
      var i;
      for (i = 0; i < players.length; i++) { try { players[i].parar(); } catch (eD1) {} }
      for (i = 0; i < waves.length; i++) { try { waves[i].destruir(); } catch (eD2) {} }
      players = []; waves = [];
      try { if (host.parentNode) { host.parentNode.removeChild(host); } } catch (eD3) {}
    }

    return { el: host, destruir: destruir };
  }

  // Prévia de entrada: usa somente os dados já carregados da Grade e redesenha
  // em memória quando a receita/CPM muda. O planejamento real continua no
  // clique de Montar, onde o editor confere a prévia exata antes de aplicar.
  function montarSimulacao(dados) {
    dados = dados || {};
    var vivo = true, waves = [];
    var host = el("div", "pv-host fx-card");
    var topo = el("div", "pv-topo");
    var estimativa = el("div", "pv-resumo");
    var nota = el("div", "pv-mini",
      "simulação leve — o plano real só nasce quando você confirma a montagem");
    var corpo = el("div", "pv-blocos");
    topo.appendChild(estimativa); host.appendChild(topo);
    host.appendChild(nota); host.appendChild(corpo);

    function limpar() {
      var i;
      for (i = 0; i < waves.length; i++) {
        try { waves[i].destruir(); } catch (eW) {}
      }
      waves = []; corpo.innerHTML = "";
    }
    function atualizar(novosDados) {
      if (!vivo) { return null; }
      if (novosDados) { dados = novosDados; }
      limpar();
      var sim = simularReceita(dados), i;
      estimativa.textContent = sim.cutOrigin === "markers" ?
        "prévia dos seus pontos de corte" : "prévia da montagem automática";
      if (!sim.blocos.length) {
        corpo.appendChild(el("div", "pv-mini",
          "crie ou restaure uma região da Grade para ver a prévia aqui"));
        return sim;
      }
      for (i = 0; i < sim.blocos.length; i++) {
        var b = sim.blocos[i], cam = b.cam || {}, mus = cam.musica || {};
        var box = el("div", "pv-bloco");
        box.appendChild(el("div", "pv-rotulo",
          "região " + (i + 1) + " · " + fmtT(b.inicio) + "–" + fmtT(b.fim) +
          (sim.cutOrigin === "markers" ? " · " + b.marcadores + " markers · " +
            b.cortesEstimados + " espaços" : " · cerca de " + b.cortesEstimados + " cortes/takes")));
        var wvHost = el("div", "pv-wv-host"); box.appendChild(wvHost);
        try {
          var durArquivo = Number(mus.dur_s) > 0 ? Number(mus.dur_s) :
            Math.max(b.sourceOut, b.duracaoS);
          var wv = VIBE.waveform.criar(wvHost, {
            durS: durArquivo, altura: 64, somenteLeitura: true, luzinha: "cortes"
          });
          waves.push(wv);
          if (cam.trilhaTimeline && cam.trilhaTimeline.energia) {
            wv.setEnvelopeTimeline(cam.trilhaTimeline.energia, cam.trilhaTimeline.dur_s);
          } else if (cam.fonteAudio) {
            wv.setPeaksDe(cam.fonteAudio, function () {});
          }
          wv.setGrade(Number(cam.bpm) || 0,
            (Number(cam.primeiraBatida) || 0) - (Number(mus.offset_timeline) || 0));
          wv.setDrops((mus.drops instanceof Array) ? mus.drops : []);
          wv.setPrimeira((Number(cam.primeiraBatida) || 0) -
            (Number(mus.offset_timeline) || 0));
          wv.setJanela(b.sourceIn, b.sourceOut);
          wv.setCortes(b.cortes);
        } catch (eCriar) {}
        corpo.appendChild(box);
      }
      return sim;
    }
    function destruir() {
      vivo = false; limpar();
      try { if (host.parentNode) { host.parentNode.removeChild(host); } } catch (eH) {}
    }
    atualizar(dados);
    return { el: host, atualizar: atualizar, destruir: destruir };
  }

  VIBE.previaDiretor = {
    cortesDoPlano: cortesDoPlano,
    validarPlanoMarkers: validarPlanoMarkers,
    agruparRajadas: agruparRajadas,
    blocoDaCamada: blocoDaCamada,
    resumoLeigo: resumoLeigo,
    estimativaCortes: estimativaCortes,
    rotuloEstimativa: rotuloEstimativa,
    simularReceita: simularReceita,
    miniaturasDoPlano: miniaturasDoPlano,
    dicaDoTake: dicaDoTake,
    lerJson: lerJson,
    montarPrevia: montarPrevia,
    montarSimulacao: montarSimulacao
  };
})();
