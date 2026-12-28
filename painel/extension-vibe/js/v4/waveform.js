/* waveform.js — forma de onda detalhada (pirâmide min/max + overlays).
   Padrão Premiere/Ableton: pico + RMS por coluna, zoom contínuo.
   Módulo independente: nada de fluxo/ponte aqui (reuso futuro: prévia do Diretor). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function _piramide(dados, bucketBase) {
    var niveis = [], bucket = bucketBase || 256;
    var n, i, j, a, b;
    n = Math.ceil(dados.length / bucket);
    var mn = new Float32Array(n), mx = new Float32Array(n), rm = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var lo = 1e9, hi = -1e9, soma = 0, ini = i * bucket,
          fim = Math.min(dados.length, ini + bucket), tot = fim - ini;
      for (j = ini; j < fim; j++) {
        var v = dados[j];
        if (v < lo) { lo = v; }
        if (v > hi) { hi = v; }
        soma += v * v;
      }
      mn[i] = lo; mx[i] = hi; rm[i] = Math.sqrt(soma / (tot || 1));
    }
    niveis.push({ bucket: bucket, min: mn, max: mx, rms: rm });
    while (niveis[niveis.length - 1].min.length > 2) {
      var ant = niveis[niveis.length - 1];
      var n2 = Math.ceil(ant.min.length / 2);
      var mn2 = new Float32Array(n2), mx2 = new Float32Array(n2), rm2 = new Float32Array(n2);
      for (i = 0; i < n2; i++) {
        a = 2 * i; b = Math.min(ant.min.length - 1, a + 1);
        mn2[i] = Math.min(ant.min[a], ant.min[b]);
        mx2[i] = Math.max(ant.max[a], ant.max[b]);
        rm2[i] = Math.sqrt((ant.rms[a] * ant.rms[a] + ant.rms[b] * ant.rms[b]) / 2);
      }
      niveis.push({ bucket: ant.bucket * 2, min: mn2, max: mx2, rms: rm2 });
    }
    return { niveis: niveis, total: dados.length };
  }

  function _tempoParaPx(t, vp) { return (t - vp.t0) / (vp.t1 - vp.t0) * vp.px; }
  function _pxParaTempo(x, vp) { return vp.t0 + (x / vp.px) * (vp.t1 - vp.t0); }

  function _zoom(vp, fator, xAncora, dur) {
    var tA = _pxParaTempo(xAncora, vp);
    var span = (vp.t1 - vp.t0) / fator;
    if (span > dur) { span = dur; }
    if (span < 0.01) { span = 0.01; }               // ~zoom máximo
    var t0 = tA - (xAncora / vp.px) * span;
    if (t0 < 0) { t0 = 0; }
    if (t0 + span > dur) { t0 = dur - span; }
    if (t0 < 0) { t0 = 0; }
    return { t0: t0, t1: t0 + span, px: vp.px };
  }

  // projeção pura das batidas: (bpm, fase, dur) -> posições em segundos
  function _ticks(bpm, faseS, durS) {
    var out = [];
    if (!(bpm > 0) || !(durS > 0)) { return out; }
    var per = 60.0 / bpm, t = faseS;
    while (t < 0) { t += per; }               // fase negativa não gera tick antes de 0
    while (t <= durS + 1e-9 && out.length < 100000) { out.push(t); t += per; }
    return out;
  }
  function _batidaMaisProxima(t, bpm, faseS) {
    if (!(bpm > 0)) { return t; }
    var per = 60.0 / bpm;
    return faseS + Math.round((t - faseS) / per) * per;
  }
  function _normalizarJanela(sourceIn, sourceOut, durS) {
    var dur = Number(durS) > 0 ? Number(durS) : 0;
    var a = Number(sourceIn), b = Number(sourceOut), troca;
    if (!isFinite(a)) { a = 0; }
    if (!isFinite(b)) { b = dur > 0 ? dur : Math.max(0, a); }
    if (a > b) { troca = a; a = b; b = troca; }
    a = Math.max(0, a); b = Math.max(0, b);
    if (dur > 0) { a = Math.min(a, dur); b = Math.min(b, dur); }
    return { sourceIn: a, sourceOut: b };
  }

  // ---- componente visual: canvas base (onda) + canvas overlay + luzinha ----
  // Guardas por toda parte: no harness de teste não existe canvas 2d de verdade
  // (getContext devolve null) — todos os desenhos viram no-op.
  // cores v2 (mockup 2026-07-17): onda azul-acinzentada QUIETA sobre grafite —
  // "antes eram tons de laranja tanto pro fundo quanto pra waveform" (dono);
  // laranja fica SÓ na batida (ticks + luzinha), overlays é que brilham.
  var CORES = {
    fundo: "#16161c", pico: "#93a4b8", rms: "#5a6a7d",
    batida: "#ffb163", drop: "#ff4d4d", primeira: "#4dd2ff", playhead: "#e8e8ec",
    corte: "#8fd14f", rajada: "#ffd14d", efeito: "#c07aff",
    sugestao: "#45d6c2", foraDeBatida: "#555"
  };
  // as 8 cores de marker do Premiere (mesma paleta das grades em fluxo.js):
  // cada música manda numa faixa da onda com a MESMA cor do chip e do drop.
  var CORES_REGIAO = ["#46b36b", "#d24b3a", "#9b6cff", "#e8912e",
                      "#e6cf3a", "#e8e8ec", "#3f7fd6", "#43c4c9"];

  // Núcleo puro da projeção região -> pixel (testável no Node, sem canvas).
  VIBE.waveformCalc = {
    regioesEmPx: function (regioes, durS, larguraPx) {
      var out = [], esc = durS > 0 ? larguraPx / durS : 0, i, r;
      for (i = 0; i < (regioes || []).length; i++) {
        r = regioes[i];
        out.push({ x: Number(r.inicio) * esc,
          w: Math.max(0, (Number(r.fim) - Number(r.inicio)) * esc),
          corIdx: Number(r.corIdx) || 0, nome: String(r.nome || "") });
      }
      return out;
    }
  };

  function criar(host, opts) {
    opts = opts || {};
    var dur = Number(opts.durS) > 0 ? Number(opts.durS) : 0;
    var altura = Number(opts.altura) > 0 ? Number(opts.altura) : 90;
    var largura = 400;
    if (host && host.getBoundingClientRect) {
      var rc = host.getBoundingClientRect();
      if (rc && rc.width > 0) { largura = rc.width; }
    }
    var vp = { t0: 0, t1: dur > 0 ? dur : 1, px: largura };
    var pir = null, bruto = null, sampleRate = 0, plano = false;
    var grade = null, drops = [], sugestoes = [], primeira = null, playhead = null;
    var janelaIn = null, janelaOut = null;
    // multi-região: cada música pinta a sua faixa e traz a sua própria grade
    var regioes = [], grades = [];
    var cbPrimeira = null, cbDrop = null, cbClicar = null, cbJanela = null;
    var luzTimer = null, ultimaBatidaIdx = null, ctxAudio = null;
    // modo conferência (prévia do Diretor): só olhar, sem editar; luzinha pode
    // piscar por CORTE previsto (lista de tempos) em vez de por batida.
    var cortes = [], ultimoCorteIdx = -1;
    var soLeitura = !!opts.somenteLeitura;
    var luzModo = opts.luzinha === "cortes" ? "cortes" : "batida";

    function anexar(pai, filho) { if (pai && pai.appendChild && filho) { pai.appendChild(filho); } }
    function novoEl(tag, cls) {
      var e = document.createElement(tag);
      try { if (cls) { e.className = cls; } } catch (eCls) {}
      return e;
    }
    var wrap = novoEl("div", "gd-wv");
    var base = novoEl("canvas", "gd-wv-base");
    var over = novoEl("canvas", "gd-wv-over");
    var luz = novoEl("div", "gd-luz");
    var aviso = novoEl("div", "gd-wv-aviso");
    try { aviso.textContent = "sem visualização da onda — o resto funciona"; } catch (eTxt) {}
    if (aviso.style) { aviso.style.display = "none"; }
    base.width = largura; base.height = altura;
    over.width = largura; over.height = altura;
    anexar(wrap, base); anexar(wrap, over); anexar(wrap, aviso);
    anexar(host, wrap); anexar(host, luz);

    function ctx2d(cv) {
      try { return cv.getContext ? cv.getContext("2d") : null; } catch (eCtx) { return null; }
    }

    function clampT(t) {
      if (!(t >= 0)) { return 0; }
      if (dur > 0 && t > dur) { return dur; }
      return t;
    }

    function minMaxRmsColuna(s0, s1) {
      // coluna de pixel cobrindo amostras [s0, s1): escolhe o nível da pirâmide
      // com bucket mais próximo POR BAIXO (nunca mais grosso que o necessário);
      // zoom fundo (< bucket base) lê as amostras cruas.
      var span = s1 - s0;
      if (span <= 0) { return null; }
      var i, lo, hi, soma, n;
      if (bruto && span < pir.niveis[0].bucket) {
        lo = 1e9; hi = -1e9; soma = 0; n = 0;
        for (i = Math.max(0, s0); i < Math.min(bruto.length, s1); i++) {
          var v = bruto[i];
          if (v < lo) { lo = v; }
          if (v > hi) { hi = v; }
          soma += v * v; n++;
        }
        if (!n) { return null; }
        return { min: lo, max: hi, rms: Math.sqrt(soma / n) };
      }
      var nivel = pir.niveis[0];
      for (i = 0; i < pir.niveis.length; i++) {
        if (pir.niveis[i].bucket <= span) { nivel = pir.niveis[i]; } else { break; }
      }
      var b0 = Math.floor(s0 / nivel.bucket), b1 = Math.max(b0 + 1, Math.ceil(s1 / nivel.bucket));
      lo = 1e9; hi = -1e9; soma = 0; n = 0;
      for (i = Math.max(0, b0); i < Math.min(nivel.min.length, b1); i++) {
        if (nivel.min[i] < lo) { lo = nivel.min[i]; }
        if (nivel.max[i] > hi) { hi = nivel.max[i]; }
        soma += nivel.rms[i] * nivel.rms[i]; n++;
      }
      if (!n) { return null; }
      return { min: lo, max: hi, rms: Math.sqrt(soma / n) };
    }

    // A conta região->pixel é a pura (VIBE.waveformCalc.regioesEmPx); aqui ela
    // recebe a DURAÇÃO DA VISTA para o zoom/pan continuarem valendo, e o
    // resultado é deslocado pelo início da janela visível.
    function regioesNaVista() {
      var span = vp.t1 - vp.t0;
      var px = VIBE.waveformCalc.regioesEmPx(regioes, span, vp.px);
      var desl = (span > 0 ? vp.t0 / span : 0) * vp.px, out = [], i;
      for (i = 0; i < px.length; i++) {
        out.push({ x: px[i].x - desl, w: px[i].w,
          corIdx: px[i].corIdx, nome: px[i].nome });
      }
      return out;
    }
    function desenharRegioes(c) {
      var lista = regioesNaVista(), i, r, cor, y;
      for (i = 0; i < lista.length; i++) {
        r = lista[i];
        if (!(r.w > 0) || r.x + r.w < 0 || r.x > base.width) { continue; }
        cor = CORES_REGIAO[r.corIdx % CORES_REGIAO.length];
        c.fillStyle = cor;
        c.globalAlpha = 0.1;                       // faixa translúcida: quieta
        c.fillRect(r.x, 0, r.w, base.height);
        c.globalAlpha = 1;
        if (i > 0) {                               // fronteira entre músicas
          c.fillStyle = cor;
          c.globalAlpha = 0.55;
          for (y = 0; y < base.height; y += 6) { c.fillRect(r.x, y, 1, 3); }
          c.globalAlpha = 1;
        }
        if (r.nome) {
          c.fillStyle = cor;
          try { c.fillText(r.nome, r.x + 4, base.height - 4); } catch (eNome) {}
        }
      }
    }

    function desenharBase() {
      var c = ctx2d(base);
      if (!c) { return; }
      c.fillStyle = CORES.fundo; c.fillRect(0, 0, base.width, base.height);
      desenharRegioes(c);
      var meio = base.height / 2, escala = (base.height / 2) - 2;
      if (plano || !pir || !(sampleRate > 0)) {
        // faixa plana: prova de vida sem dados (fail-soft)
        c.fillStyle = CORES.rms; c.fillRect(0, meio - 1, base.width, 2);
        return;
      }
      var x, t0, t1, s0, s1, col;
      for (x = 0; x < base.width; x++) {
        t0 = _pxParaTempo(x, vp); t1 = _pxParaTempo(x + 1, vp);
        s0 = Math.floor(t0 * sampleRate); s1 = Math.max(s0 + 1, Math.floor(t1 * sampleRate));
        col = minMaxRmsColuna(s0, s1);
        if (!col) { continue; }
        c.fillStyle = CORES.pico;
        c.fillRect(x, meio - col.max * escala, 1, Math.max(1, (col.max - col.min) * escala));
        c.fillStyle = CORES.rms;
        c.fillRect(x, meio - col.rms * escala, 1, Math.max(1, 2 * col.rms * escala));
      }
    }

    function linhaV(c, t, cor, w) {
      if (t == null || t < vp.t0 || t > vp.t1) { return; }
      var x = _tempoParaPx(t, vp);
      c.fillStyle = cor; c.fillRect(x - (w / 2), 0, w, over.height);
    }
    // ticks de uma grade dentro de um intervalo (a grade única passa o intervalo
    // vazio = a vista inteira; cada região passa o seu [inicio, fim])
    function desenharTicks(c, bpm, faseS, tIni, tFim) {
      if (!(bpm > 0)) { return; }
      var per = 60.0 / bpm, fase = Number(faseS) || 0;
      var a = isFinite(Number(tIni)) ? Math.max(vp.t0, Number(tIni)) : vp.t0;
      var b = isFinite(Number(tFim)) ? Math.min(vp.t1, Number(tFim)) : vp.t1;
      if (!(b > a)) { return; }
      var k = Math.ceil((a - fase) / per - 1e-9);
      var t = fase + k * per, passos = 0;
      // ticks discretos (mockup v2: opacity .16) — a onda fica quieta mesmo
      // com centenas de marcadores; quem brilha é a luzinha e os overlays
      c.fillStyle = CORES.batida;
      c.globalAlpha = 0.16;
      while (t <= b + 1e-9 && passos < over.width * 2) {
        if (t >= 0 && (!(dur > 0) || t <= dur)) { c.fillRect(_tempoParaPx(t, vp), 0, 1, over.height); }
        t += per; passos++;
      }
      c.globalAlpha = 1;
    }
    function desenharOverlay() {
      var c = ctx2d(over);
      if (!c) { return; }
      c.clearRect(0, 0, over.width, over.height);
      var i;
      if (grades.length) {
        for (i = 0; i < grades.length; i++) {
          desenharTicks(c, Number(grades[i].bpm), grades[i].fase,
            grades[i].inicio, grades[i].fim);
        }
      } else if (grade && grade.bpm > 0) {
        desenharTicks(c, grade.bpm, grade.fase, null, null);
      }
      for (i = 0; i < cortes.length; i++) {
        var ct = cortes[i];
        if (!ct) { continue; }
        if (ct.tipo === "rajada") {
          // bloquinho no topo cobrindo o trecho da rajada (não uma parede de ticks)
          if (ct.t1 != null && ct.t1 > ct.t && ct.t1 >= vp.t0 && ct.t <= vp.t1) {
            var xr0 = _tempoParaPx(Math.max(ct.t, vp.t0), vp);
            var xr1 = _tempoParaPx(Math.min(ct.t1, vp.t1), vp);
            c.fillStyle = CORES.rajada;
            c.fillRect(xr0, 0, Math.max(3, xr1 - xr0), 5);
          }
          linhaV(c, ct.t, CORES.rajada, 3);
        } else if (ct.tipo === "efeito") {
          linhaV(c, ct.t, CORES.efeito, 2);
        } else {
          // corte fora de qualquer batida confiável: cinza, sem prometer grade
          linhaV(c, ct.t, ct.foraDeBatida ? CORES.foraDeBatida : CORES.corte, 1);
        }
      }
      // Propostas da análise: outra cor e um pequeno topo. Não entram em
      // `cortes`; portanto olhar a onda nunca transforma sugestão em marker.
      for (i = 0; i < sugestoes.length; i++) {
        var sug = sugestoes[i], ts = Number(sug && typeof sug === "object" ? sug.t : sug);
        if (!isFinite(ts)) { continue; }
        linhaV(c, ts, CORES.sugestao, 2);
        if (ts >= vp.t0 && ts <= vp.t1) {
          c.fillStyle = CORES.sugestao;
          c.fillRect(_tempoParaPx(ts, vp) - 3, 0, 6, 5);
        }
      }
      if (janelaIn != null && janelaOut != null) {
        var xIn = _tempoParaPx(janelaIn, vp), xOut = _tempoParaPx(janelaOut, vp);
        c.fillStyle = "#090a0e"; c.globalAlpha = 0.72;
        if (xIn > 0) { c.fillRect(0, 0, Math.min(over.width, xIn), over.height); }
        if (xOut < over.width) {
          c.fillRect(Math.max(0, xOut), 0, over.width - Math.max(0, xOut), over.height);
        }
        c.globalAlpha = 1;
        linhaV(c, janelaIn, CORES.primeira, 4);
        linhaV(c, janelaOut, CORES.primeira, 4);
      }
      for (i = 0; i < drops.length; i++) { linhaV(c, drops[i], CORES.drop, 3); }
      if (primeira != null) {
        linhaV(c, primeira, CORES.primeira, 3);
        if (primeira >= vp.t0 && primeira <= vp.t1) {
          c.fillStyle = CORES.primeira;
          try { c.fillText("1ª", _tempoParaPx(primeira, vp) + 5, 10); } catch (eTx) {}
        }
      }
      linhaV(c, playhead, CORES.playhead, 1);
    }
    function redesenharTudo() { desenharBase(); desenharOverlay(); }

    function modoPlano() {
      plano = true;
      if (aviso.style) { aviso.style.display = ""; }
      redesenharTudo();
    }

    function classeLuz(add, nome) {
      if (!luz || !luz.classList) { return; }
      try { if (add) { luz.classList.add(nome); } else { luz.classList.remove(nome); } } catch (eLz) {}
    }
    function piscar(forte) {
      if (ret && typeof ret._testePiscar === "function") {
        try { ret._testePiscar(!!forte); } catch (eTp) {}
      }
      classeLuz(true, forte ? "gd-luz-drop" : "gd-luz-on");
      if (luzTimer) { clearTimeout(luzTimer); }
      luzTimer = setTimeout(function () {
        classeLuz(false, "gd-luz-on"); classeLuz(false, "gd-luz-drop");
      }, 90);
    }
    function pertoDeDrop(t, jan) {
      for (var i = 0; i < drops.length; i++) {
        if (Math.abs(drops[i] - t) <= jan) { return true; }
      }
      return false;
    }

    // ---- interação: roda = zoom no cursor; arrasto = 1ª batida / drop / pan;
    //      clique fora dos handles = seek ----
    // O mouse chega em pixel de TELA; a régua interna (_tempoParaPx) fala em
    // pixel do CANVAS. Os dois só coincidem enquanto «over.width» — o buffer,
    // fotografado UMA vez na criação — for igual à largura que o CSS pinta, e o
    // v4.css estica o canvas pra 100% do host («.gd-wv canvas{width:100%}»).
    // Quando o painel é redimensionado depois, ou quando a onda nasce num host
    // ainda sem largura (aí «largura» cai no fallback de 400px), a divergência
    // é ZERO na borda esquerda e MÁXIMA na direita: a alça de ENTRADA continua
    // pegável e a de SAÍDA — que mora no fim da faixa — fica fora de alcance.
    // Converter aqui conserta os dois lados de uma vez, e é no-op quando as
    // duas larguras batem (o caso normal e o dos testes).
    function xDoEvento(ev) {
      var left = 0, larguraCss = 0;
      if (over.getBoundingClientRect) {
        var r = over.getBoundingClientRect();
        if (r) { left = r.left || 0; larguraCss = Number(r.width) || 0; }
      }
      var x = (ev.clientX || 0) - left;
      if (larguraCss > 0 && over.width > 0 &&
          Math.abs(larguraCss - over.width) > 0.5) {
        x = x * (over.width / larguraCss);
      }
      return x;
    }
    function hit(x, t, tol) {
      return t != null && Math.abs(_tempoParaPx(t, vp) - x) <= tol;
    }
    var arrasto = null;
    function aoMouseDown(ev) {
      var x = xDoEvento(ev), i;
      arrasto = { tipo: "pan", x0: x, vpT0: vp.t0, moveu: false, idx: -1 };
      if (!soLeitura) {
        // alças da janela: tolerância generosa e, quando as duas coincidem,
        // decide pelo lado do cursor (regressão medida 17/08: fim "travado").
        // A ORDEM importa — testar a entrada primeiro e sair no primeiro acerto
        // entrega SEMPRE a entrada quando as duas caem debaixo do cursor, e o
        // fim vira uma alça que ninguém consegue pegar (B5 no Mac).
        var hIn = hit(x, janelaIn, 10), hOut = hit(x, janelaOut, 10);
        if (hIn && hOut) {
          var meio = (_tempoParaPx(janelaIn, vp) + _tempoParaPx(janelaOut, vp)) / 2;
          hOut = x >= meio; hIn = !hOut;
        }
        if (hOut) { arrasto.tipo = "janelaOut"; }
        else if (hIn) { arrasto.tipo = "janelaIn"; }
        else if (hit(x, primeira, 4)) { arrasto.tipo = "primeira"; }
        else {
          for (i = 0; i < drops.length; i++) {
            if (hit(x, drops[i], 4)) { arrasto.tipo = "drop"; arrasto.idx = i; break; }
          }
        }
      }
      if (document.addEventListener) {
        document.addEventListener("mousemove", aoMouseMove);
        document.addEventListener("mouseup", aoMouseUp);
      }
      if (ev.preventDefault) { ev.preventDefault(); }
    }
    function aoMouseMove(ev) {
      if (!arrasto) { return; }
      var x = xDoEvento(ev);
      if (Math.abs(x - arrasto.x0) > 2) { arrasto.moveu = true; }
      if (arrasto.tipo === "primeira") {
        primeira = clampT(_pxParaTempo(x, vp));
        desenharOverlay();
        if (cbPrimeira) { cbPrimeira(primeira); }
      } else if (arrasto.tipo === "drop") {
        drops[arrasto.idx] = clampT(_pxParaTempo(x, vp));
        desenharOverlay();
        if (cbDrop) { cbDrop(arrasto.idx, drops[arrasto.idx]); }
      } else if (arrasto.tipo === "janelaIn" || arrasto.tipo === "janelaOut") {
        var novo = clampT(_pxParaTempo(x, vp));
        if (arrasto.tipo === "janelaIn") {
          janelaIn = Math.min(novo, Math.max(0, janelaOut - 0.05));
        } else {
          janelaOut = Math.max(novo, janelaIn + 0.05);
          if (dur > 0) { janelaOut = Math.min(janelaOut, dur); }
        }
        desenharOverlay();
        if (cbJanela) { cbJanela(janelaIn, janelaOut, arrasto.tipo); }
      } else {
        var span = vp.t1 - vp.t0;
        var t0 = arrasto.vpT0 - ((x - arrasto.x0) / vp.px) * span;
        if (t0 < 0) { t0 = 0; }
        if (dur > 0 && t0 + span > dur) { t0 = Math.max(0, dur - span); }
        vp = { t0: t0, t1: t0 + span, px: vp.px };
        redesenharTudo();
      }
    }
    function aoMouseUp(ev) {
      if (document.removeEventListener) {
        document.removeEventListener("mousemove", aoMouseMove);
        document.removeEventListener("mouseup", aoMouseUp);
      }
      if (arrasto && arrasto.tipo === "pan" && !arrasto.moveu && cbClicar) {
        cbClicar(clampT(_pxParaTempo(xDoEvento(ev), vp)));
      }
      // soltou a alça da janela: avisa com sufixo ":fim" pra quem quiser
      // aplicar snap só no release (arrasto livre, sem sensação de travamento)
      if (arrasto && (arrasto.tipo === "janelaIn" || arrasto.tipo === "janelaOut") && cbJanela) {
        var tipoSolto = arrasto.tipo;
        arrasto = null;                 // a guarda do setJanela cai ANTES do
        cbJanela(janelaIn, janelaOut, tipoSolto + ":fim");   // valor final pousar
        return;
      }
      arrasto = null;
    }
    function aoRoda(ev) {
      if (ev.preventDefault) { ev.preventDefault(); }
      var fator = (ev.deltaY || 0) < 0 ? 1.25 : 0.8;
      vp = _zoom(vp, fator, xDoEvento(ev), dur > 0 ? dur : vp.t1);
      redesenharTudo();
    }
    if (over.addEventListener) {
      over.addEventListener("mousedown", aoMouseDown);
      over.addEventListener("wheel", aoRoda);
    }

    // ---- carga do áudio: XHR file:// + decodeAudioData; erro → modo plano ----
    function setPeaksDe(path, cb) {
      cb = cb || function () {};
      var AC = window.AudioContext || window.webkitAudioContext;
      var temXHR = (typeof XMLHttpRequest !== "undefined");
      if (!AC || !temXHR) { modoPlano(); cb(false); return; }
      var url = String(path || "");
      if (url.indexOf("file:") !== 0) {
        url = "file:///" + url.replace(/\\/g, "/").replace(/^\/+/, "");
      }
      try {
        var req = new XMLHttpRequest();
        req.open("GET", encodeURI(url), true);
        req.responseType = "arraybuffer";
        req.onload = function () {
          if (!req.response) { modoPlano(); cb(false); return; }
          decodificar(req.response, cb, AC);
        };
        req.onerror = function () { modoPlano(); cb(false); };
        req.send();
      } catch (eReq) { modoPlano(); cb(false); }
    }
    // A leitura da timeline já entrega energia a 20 Hz. Transformamos cada
    // ponto num par simétrico (-energia/+energia) e alimentamos a MESMA
    // pirâmide do arquivo de áudio — sem criar outro componente de waveform.
    function setEnvelopeTimeline(envelope, durS) {
      envelope = envelope || {};
      var valores = envelope.v || envelope.valores || [];
      var passo = Number(envelope.passo_s || envelope.passoS || 0);
      if (!(passo > 0) || !valores || !valores.length) { modoPlano(); return false; }
      try {
        var mono = new Float32Array(valores.length * 2), i, v;
        for (i = 0; i < valores.length; i++) {
          v = Math.max(0, Math.min(1, Number(valores[i]) || 0));
          mono[i * 2] = -v; mono[i * 2 + 1] = v;
        }
        sampleRate = 2.0 / passo;
        dur = Number(durS || envelope.dur_s) > 0 ? Number(durS || envelope.dur_s) :
          valores.length * passo;
        vp = { t0: 0, t1: dur > 0 ? dur : 1, px: vp.px };
        bruto = mono; pir = _piramide(mono, 64); plano = false;
        if (aviso.style) { aviso.style.display = "none"; }
        redesenharTudo();
        return true;
      } catch (eEnv) { modoPlano(); return false; }
    }
    function decodificar(buf, cb, AC) {
      try {
        ctxAudio = new AC();
        ctxAudio.decodeAudioData(buf, function (audio) {
          try {
            var canais = audio.numberOfChannels || 1, n = audio.length;
            var mono = new Float32Array(n), c, i, d;
            for (c = 0; c < canais; c++) {
              d = audio.getChannelData(c);
              for (i = 0; i < n; i++) { mono[i] += d[i] / canais; }
            }
            sampleRate = audio.sampleRate;
            if (!(dur > 0)) { dur = audio.duration; vp = { t0: 0, t1: dur, px: vp.px }; }
            bruto = mono;
            pir = _piramide(mono, 256);
            plano = false;
            if (aviso.style) { aviso.style.display = "none"; }
            redesenharTudo();
            cb(true);
          } catch (eMix) { modoPlano(); cb(false); }
          try { if (ctxAudio && ctxAudio.close) { ctxAudio.close(); } } catch (eCl) {}
          ctxAudio = null;
        }, function () {
          modoPlano(); cb(false);
          try { if (ctxAudio && ctxAudio.close) { ctxAudio.close(); } } catch (eCl2) {}
          ctxAudio = null;
        });
      } catch (eDec) { modoPlano(); cb(false); }
    }

    var ret = {
      setPeaksDe: setPeaksDe,
      setEnvelopeTimeline: setEnvelopeTimeline,
      setSugestoes: function (lista) {
        sugestoes = (lista || []).slice();
        desenharOverlay();
      },
      setRegioes: function (lista) {
        regioes = (lista || []).slice();
        redesenharTudo();
      },
      setGrades: function (lista) {
        grades = (lista || []).slice();
        desenharOverlay();
      },
      _testeRegioes: function () { return regioes; },
      _testeGrades: function () { return grades; },
      setGrade: function (bpm, faseS) {
        grade = { bpm: Number(bpm) || 0, fase: Number(faseS) || 0 };
        ultimaBatidaIdx = null;
        desenharOverlay();
      },
      setDrops: function (lista) {
        drops = (lista || []).slice();
        desenharOverlay();
      },
      setCortes: function (lista) {
        cortes = (lista || []).slice();
        ultimoCorteIdx = -1;
        desenharOverlay();
      },
      _testeCortes: function () { return cortes; },
      // Enquanto a alça está NA MÃO do editor, quem manda na janela é o mouse.
      // Quem consome o aoMexerJanela repinta a cada movimento e devolve o valor
      // já TRATADO (o assistente aplica snap na batida) — aceitar essa devolução
      // no meio do arrasto puxa a alça de volta a cada quadro, que é a sensação
      // de "travado" do B5. No mouseup a guarda cai antes do evento ":fim", e o
      // valor final do dono pousa normalmente.
      setJanela: function (sourceIn, sourceOut) {
        if (arrasto && (arrasto.tipo === "janelaIn" || arrasto.tipo === "janelaOut")) { return; }
        var j = _normalizarJanela(sourceIn, sourceOut, dur);
        janelaIn = j.sourceIn; janelaOut = j.sourceOut;
        desenharOverlay();
      },
      aoMexerJanela: function (fn) { cbJanela = fn; },
      setPrimeira: function (t) { primeira = (t == null) ? null : Number(t); desenharOverlay(); },
      setPlayhead: function (t) {
        playhead = (t == null) ? null : Number(t);
        desenharOverlay();
        if (playhead == null) { return; }
        if (luzModo === "cortes") {
          // pisca a cada CORTE previsto cruzado; seek pra trás só reposiciona
          var quantos = 0;
          for (var ci = 0; ci < cortes.length; ci++) { if (cortes[ci] && cortes[ci].t <= playhead) { quantos++; } }
          if (quantos !== ultimoCorteIdx) {
            if (ultimoCorteIdx >= 0 && quantos > ultimoCorteIdx) {
              piscar(cortes[quantos - 1] && cortes[quantos - 1].tipo !== "corte");
            }
            ultimoCorteIdx = quantos;
          }
          return;
        }
        if (!grade || !(grade.bpm > 0)) { return; }
        var per = 60.0 / grade.bpm;
        var idx = Math.floor((playhead - grade.fase) / per + 1e-9);
        if (idx !== ultimaBatidaIdx) {
          if (ultimaBatidaIdx != null && playhead >= grade.fase) { piscar(pertoDeDrop(playhead, per / 2)); }
          ultimaBatidaIdx = idx;
        }
      },
      aoArrastarPrimeira: function (fn) { cbPrimeira = fn; },
      aoMexerDrop: function (fn) { cbDrop = fn; },
      aoClicar: function (fn) { cbClicar = fn; },
      zoomPara: function (t0, t1) {
        if (!(t1 > t0)) { return; }
        var d = dur > 0 ? dur : t1;
        vp = { t0: Math.max(0, t0), t1: Math.min(d, t1), px: vp.px };
        if (!(vp.t1 > vp.t0)) { vp = { t0: 0, t1: d, px: vp.px }; }
        redesenharTudo();
      },
      redesenhar: redesenharTudo,
      elemento: wrap,
      luzEl: luz,
      destruir: function () {
        pir = null; bruto = null;
        if (luzTimer) { clearTimeout(luzTimer); luzTimer = null; }
        try { if (ctxAudio && ctxAudio.close) { ctxAudio.close(); } } catch (eCl3) {}
        ctxAudio = null;
        try {
          if (wrap.parentNode) { wrap.parentNode.removeChild(wrap); }
          if (luz.parentNode) { luz.parentNode.removeChild(luz); }
        } catch (eRm) {}
      }
    };
    return ret;
  }

  VIBE.waveform = {
    criar: criar,
    _piramide: _piramide,
    _tempoParaPx: _tempoParaPx,
    _pxParaTempo: _pxParaTempo,
    _zoom: _zoom,
    _ticks: _ticks,
    _batidaMaisProxima: _batidaMaisProxima,
    _normalizarJanela: _normalizarJanela
  };
})();
