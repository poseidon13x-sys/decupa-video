/* Casamento take ↔ clipes da sequência ativa (filtro "usados", 24/jul).
   Puro: sem DOM, sem ponte — recebe o dump do editarDumpTimeline já parseado. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  function canon(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
  function seg(v) { return Number(v && v.seconds != null ? v.seconds : v); }
  function indexarDump(dump) {
    var mapa = {}, video = (dump && dump.video) || [];
    for (var i = 0; i < video.length; i++) {
      var c = video[i];
      if (!c || c.desabilitado || !c.path) { continue; }
      var inS = seg(c.inPoint), st = seg(c.start), en = seg(c.end);
      if (!isFinite(inS)) { continue; }
      var dur = (isFinite(en) && isFinite(st)) ? Math.max(0, en - st) : 0;
      var k = canon(c.path);
      (mapa[k] = mapa[k] || []).push({ in: inS, out: inS + dur });
    }
    return { seqId: String((dump && dump.seq && dump.seq.sequenceID) || ""),
      fps: Number(dump && dump.seq && dump.seq.fps) || 30, mapa: mapa };
  }
  // casa UM take contra uma lista de clipes (mesmo arquivo) com a fps dada.
  // Extraído do usado() pra o nível-de-projeto (usadoNivel) reusar sem duplicar
  // a tolerância inPoint OU overlap ≥50%.
  function _casa(take, clipes, fps) {
    var tol = Math.max(0.003, 1.1 / fps);
    var tIn = Number(take["in"] || 0), tOut = Number(take.out);
    if (!isFinite(tOut)) { tOut = tIn; }
    for (var i = 0; i < clipes.length; i++) {
      var c = clipes[i];
      if (Math.abs(c["in"] - tIn) <= tol) { return true; }      // take inteiro (Montar)
      var ov = Math.min(c.out, tOut) - Math.max(c["in"], tIn);   // take aparado na mão
      var durC = Math.max(0.0001, c.out - c["in"]);
      if (ov > 0 && ov >= durC * 0.5) { return true; }
    }
    return false;
  }
  function usado(take, idx) {
    if (!take || !idx || !idx.mapa) { return false; }
    var clipes = idx.mapa[canon(take.origAbs || take.src)];
    if (!clipes || !clipes.length) { return false; }
    var fps = Number(take.eventoFps) || idx.fps || 30;
    return _casa(take, clipes, fps);
  }
  // Índice do PROJETO INTEIRO (todas as sequências): mapa arquivo -> clipes, cada
  // clipe carregando de qual sequência veio (seqId/seqNome/fps). Base dos dois
  // níveis do filtro/selo — "usado nesta" × "usado geral" (spec §F2.2).
  function indexarDumpProjeto(dump) {
    var seqs = (dump && dump.seqs) || [], mapa = {}, i, j;
    for (i = 0; i < seqs.length; i++) {
      var s = seqs[i], sid = String((s.seq && s.seq.sequenceID) || "");
      var nome = String((s.seq && s.seq.nome) || ""), video = s.video || [];
      for (j = 0; j < video.length; j++) {
        var c = video[j];
        if (!c || c.desabilitado || !c.path) { continue; }
        var inS = seg(c.inPoint), st = seg(c.start), en = seg(c.end);
        if (!isFinite(inS)) { continue; }
        var dur = (isFinite(en) && isFinite(st)) ? Math.max(0, en - st) : 0;
        var k = canon(c.path);
        (mapa[k] = mapa[k] || []).push({ "in": inS, out: inS + dur, seqId: sid, seqNome: nome,
          fps: Number(s.seq && s.seq.fps) || 30 });
      }
    }
    return { ativaId: String((dump && dump.ativaId) || ""), mapa: mapa };
  }
  // NÍVEL de uso de um take: null (não usado), "seq" (está na ativa) ou "projeto"
  // (só em outra(s) sequência(s)). Devolve também os nomes das sequências.
  function usadoNivel(take, idx) {
    if (!take || !idx || !idx.mapa) { return null; }
    var clipes = idx.mapa[canon(take.origAbs || take.src)] || [];
    var nomes = {}, naAtiva = false, achou = false, i;
    for (i = 0; i < clipes.length; i++) {
      if (_casa(take, [clipes[i]], Number(take.eventoFps) || clipes[i].fps || 30)) {
        achou = true; nomes[clipes[i].seqNome] = 1;
        if (clipes[i].seqId === idx.ativaId) { naAtiva = true; }
      }
    }
    if (!achou) { return null; }
    var lista = [], k; for (k in nomes) { if (nomes.hasOwnProperty(k)) { lista.push(k); } }
    return { nivel: naAtiva ? "seq" : "projeto", seqs: lista.sort() };
  }
  VIBE.takesUsados = { indexarDump: indexarDump, usado: usado,
    indexarDumpProjeto: indexarDumpProjeto, usadoNivel: usadoNivel };
})();
