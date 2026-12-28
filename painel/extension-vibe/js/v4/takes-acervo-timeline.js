/* Casamento clipes da SELEÇÃO da timeline ↔ takes de TODOS os acervos do
   projeto (spec docs/superpowers/specs/2026-08-06-acervo-da-selecao-timeline-design.md).
   Puro, padrão takes-usados.js: sem DOM, sem ponte — recebe os clips do
   livreDecupSelPreparar e os descritores de eventosSelecionados().todos e
   devolve referências no contrato da CLI criar-selecao. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  // fração do MENOR lado (clipe ou take) que vincula sozinha no nível 3;
  // abaixo disso vira quase-match e a decisão é do editor. Constante única.
  var CORTE_SOBREPOSICAO = 0.5;

  function canon(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
  function baseNome(p) { var s = canon(p); return s.slice(s.lastIndexOf("/") + 1); }
  function tolDe(fps) { return Math.max(0.003, 1.1 / (Number(fps) || 30)); }

  // achata um descritor legível em takes casáveis (imagem; lixo entra também —
  // os cards tratam lixo como 4ª pilha e a seleção do editor manda)
  function takesDoAcervo(d) {
    var man = d.man, out = [], fpsEvento, orig, listas, li, i, t;
    if (!man) { return out; }
    if (man.origem_takes === "fala") { return out; }   // classe Fala: só pela ponte de fala
    fpsEvento = Number((man.sequencia || {}).fps || man.fps || 30) || 30;
    orig = man.originais || {};
    listas = [man.takes || [], man.lixo || []];
    for (li = 0; li < listas.length; li++) {
      for (i = 0; i < listas[li].length; i++) {
        t = listas[li][i];
        if (!t || typeof t !== "object") { continue; }
        var caminho = orig[t.src] || t.orig || t.src;
        var fps = Number(t._fpsOrigem) || fpsEvento;
        var tIn = Number(t["in"] || 0), tOut = Number(t.out);
        if (!caminho || !isFinite(tIn) || !isFinite(tOut) || tOut <= tIn) { continue; }
        out.push({ eventoIdOrigem: String(t._eventoIdOrigem || d.id || ""),
          manifestoOrigem: String(t._manifestoOrigem || d.manifesto || ""),
          acervoNome: d.nome, orig: caminho, "in": tIn, out: tOut, fps: fps });
      }
    }
    return out;
  }

  // caminhos cuja classe é Fala — nunca vinculam; geram aviso no modal
  // (espelho leve de acervo_selecao.fontes_de_fala do brain)
  function fontesDeFala(man) {
    var fontes = {}, donos = [], i, c, k;
    if (!man || typeof man !== "object") { return fontes; }
    function marcar(v) { var kc = canon(v); if (kc) { fontes[kc] = 1; } }
    var fala = (man.anotacoes || {}).fala;
    if (fala && typeof fala === "object" && !(fala instanceof Array)) { donos.push(fala); }
    if (man.origem_takes === "fala") { donos.push(man); }
    for (i = 0; i < donos.length; i++) {
      var m = donos[i], orig = m.originais || {};
      for (k in orig) {
        if (orig.hasOwnProperty(k)) {
          marcar(orig[k]);
          marcar((man.originais || {})[k]);
          marcar((man.proxies || {})[k]);
        }
      }
      var clipes = m.clipes || [];
      for (c = 0; c < clipes.length; c++) {
        if (clipes[c]) { marcar(clipes[c].original || clipes[c].orig || clipes[c].path); }
      }
    }
    return fontes;
  }

  function chaveRef(tk) {
    return tk.eventoIdOrigem + "|" + canon(tk.orig) + "|" + Math.round(tk["in"] * tk.fps);
  }
  function refDe(tk) {
    return { eventoIdOrigem: tk.eventoIdOrigem, orig: tk.orig,
      inFrame: Math.round(tk["in"] * tk.fps), manifestoOrigem: tk.manifestoOrigem };
  }

  // níveis 1-3 contra UM take -> {nivel, fracao}. fracao>0 com nivel 0 = quase.
  function nivelDoPar(clip, tk, permitirSobre) {
    var tol = tolDe(tk.fps);
    var a = Number(clip.srcIn), b = Number(clip.srcOut);
    if (!isFinite(a) || !isFinite(b) || b <= a) { return { nivel: 0, fracao: 0 }; }
    if (Math.abs(a - tk["in"]) <= tol && Math.abs(b - tk.out) <= tol) {
      return { nivel: 1, fracao: 1 };
    }
    if (a >= tk["in"] - tol && b <= tk.out + tol) { return { nivel: 2, fracao: 1 }; }
    var ov = Math.min(b, tk.out) - Math.max(a, tk["in"]);
    if (ov <= 0) { return { nivel: 0, fracao: 0 }; }
    var fracao = ov / Math.max(0.0001, Math.min(b - a, tk.out - tk["in"]));
    if (permitirSobre && fracao >= CORTE_SOBREPOSICAO) { return { nivel: 3, fracao: fracao }; }
    return { nivel: 0, fracao: fracao };
  }

  function indexar(descritores) {
    var idx = { porArquivo: {}, porBase: {}, fala: {}, pulados: [], legiveis: 0 };
    (descritores || []).forEach(function (d) {
      if (!d) { return; }
      if (d.status !== "ok" || !d.man) {
        if (d.status !== "vazio") { idx.pulados.push(String(d.nome || d.manifesto || "?")); }
        return;
      }
      idx.legiveis++;
      var fontes = fontesDeFala(d.man), kf;
      for (kf in fontes) { if (fontes.hasOwnProperty(kf)) { idx.fala[kf] = 1; } }
      takesDoAcervo(d).forEach(function (tk) {
        var ka = canon(tk.orig), kb = baseNome(tk.orig);
        (idx.porArquivo[ka] = idx.porArquivo[ka] || []).push(tk);
        var b = idx.porBase[kb] = idx.porBase[kb] || { caminhos: {}, takes: [] };
        b.caminhos[ka] = 1; b.takes.push(tk);
      });
    });
    return idx;
  }

  function casarClipe(clip, idx) {
    var candidatos = idx.porArquivo[canon(clip.orig)] || [], fallback = false;
    if (!candidatos.length) {
      // letra de drive mudou (F:->I:): basename resolve, mas SÓ quando é único
      // no conjunto inteiro de acervos e a janela casa nos níveis 1-2 — o caso
      // C0001.MP4/proxies repetidos fica de fora de propósito.
      var base = idx.porBase[baseNome(clip.orig)], n = 0, kc;
      if (base) {
        for (kc in base.caminhos) { if (base.caminhos.hasOwnProperty(kc)) { n++; } }
        if (n === 1) { candidatos = base.takes; fallback = true; }
      }
    }
    var vinc = [], melhor = null, i, r;
    for (i = 0; i < candidatos.length; i++) {
      r = nivelDoPar(clip, candidatos[i], !fallback);
      if (r.nivel > 0) { vinc.push(candidatos[i]); }
      else if (r.fracao > 0 && !fallback && (!melhor || r.fracao > melhor.fracao)) {
        // quase-match por basename também é proibido: sem caminho confirmado
        // não se sugere vínculo
        melhor = { take: candidatos[i], fracao: r.fracao };
      }
    }
    return { vinculados: vinc, quase: vinc.length ? null : melhor };
  }

  function cruzar(clips, descritores) {
    clips = clips || [];
    var idx = indexar(descritores);
    var out = { vinculados: [], porAcervo: {}, quase: [], semNada: [],
      avisosFala: [], acervosPulados: idx.pulados, erro: null };
    if (!clips.length) { out.erro = "selecione 1+ clipes de vídeo na timeline"; return out; }
    if (!idx.legiveis) { out.erro = "nenhum acervo legível neste projeto"; return out; }
    var vistos = {};
    clips.forEach(function (c) {
      var r = casarClipe(c, idx), i, tk, k;
      if (r.vinculados.length) {
        for (i = 0; i < r.vinculados.length; i++) {
          tk = r.vinculados[i]; k = chaveRef(tk);
          if (vistos[k]) { continue; }
          vistos[k] = 1;
          out.vinculados.push(refDe(tk));
          out.porAcervo[tk.acervoNome] = (out.porAcervo[tk.acervoNome] || 0) + 1;
        }
        return;
      }
      if (r.quase) {
        out.quase.push({ clip: c, take: r.quase.take, ref: refDe(r.quase.take),
          chave: chaveRef(r.quase.take), fracao: r.quase.fracao });
        return;
      }
      if (idx.fala[canon(c.orig)]) { out.avisosFala.push(c); return; }
      out.semNada.push(c);
    });
    return out;
  }

  VIBE.takesAcervoTimeline = { cruzar: cruzar, CORTE_SOBREPOSICAO: CORTE_SOBREPOSICAO,
    _takesDoAcervo: takesDoAcervo, _nivelDoPar: nivelDoPar, _fontesDeFala: fontesDeFala };
})();
