/* DECUPA.VIDEO v4 — portao.js
   Helpers PUROS de confiabilidade (design 2026-07-17, regras R1/R2):
   - insistir(): um portão que CONSERTA estado (ativa/cria/salva/recarrega)
     nunca desiste sem re-conferir — espera curto e confere de novo antes de
     admitir falha. Mata o "funciona no 2º clique" na 1ª clicada.
   Sem DOM, sem ponte, sem host: tudo aqui roda puro no node (testes) e no
   painel. Módulo no padrão da casa (IIFE, ES5, window.VIBE.portao). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // Tenta, confere; não conferiu → espera e confere de novo (esperasMs, ex.
  // [300, 300]); só então admite falha. Devolve Promise<{ok, ...}> — o objeto
  // do conferir passa inteiro (valor, motivo etc.).
  // - tentar que LANÇA encerra na hora com {ok:false, erro} (quem quiser que a
  //   conferência decida embrulha o tentar pra não lançar).
  // - conferir que LANÇA conta como "ainda não conferiu": espera e tenta de
  //   novo — o transiente do host é exatamente o que se está atravessando; o
  //   erro só aparece no resultado se persistir até o fim das esperas.
  function insistir(tentar, conferir, esperasMs) {
    var esperas = (esperasMs || [300, 300]).slice(0);
    function espera(v) {
      if (!esperas.length) { return v || { ok: false }; }
      var ms = esperas.shift();
      return new Promise(function (res) { setTimeout(res, ms); }).then(checa);
    }
    function checa() {
      return Promise.resolve().then(conferir).then(function (v) {
        if (v && v.ok) { return v; }
        return espera(v);
      }, function (e) {
        return espera({ ok: false, erro: String(e && e.message || e) });
      });
    }
    return Promise.resolve().then(tentar).then(checa, function (e) {
      return { ok: false, erro: String(e && e.message || e) };
    });
  }

  // R2 — verdade derivada: o ✓ de cada estação nasce do que EXISTE na memória
  // do projeto (mem) e no estado local (est), nunca de uma verdade gravada à
  // parte. NUNCA lê o host — quem chama junta os snapshots. Cadeia: uma etapa
  // só conta feita se a anterior conta.
  // - comecar: setup concluído E com a origem gravada (bin dos brutos)
  // - decupar: manifest de movimento OU de fala apontado na memória (ou pool
  //   real contada no estado)
  // - montar: grade REALIZADA na timeline OU cache de montagem sem batida (ela
  //   não deixa rastro na memória — o cache é o único registro). Receita salva
  //   sem markers continua recuperável, mas não ganha ✓.
  // - refinar/finalizar: só existem no host — valem pelo cache, na cadeia
  function derivarFeitas(mem, est) {
    mem = mem || {}; est = est || {};
    var cache = (est.nav || {}).feitas || {};
    var setup = mem.setup || est.setup || {};
    var origem = setup.origem || {};
    var comecar = !!(setup.concluido && origem.binNodeId);
    var dec = mem.decupagens || {};
    var pool = est.pool || {};
    var decupar = comecar && !!(dec.movimento || dec.fala || Number(pool.count) > 0);
    var camadas = (mem.camadas instanceof Array) ? mem.camadas : [];
    var gradeRealizada = camadas.some(function (c) {
      return !!(c && c.realizacao && c.realizacao.estado === "realized");
    });
    var montar = comecar && !!(gradeRealizada || cache.montar);
    var refinar = montar && !!cache.refinar;
    var finalizar = refinar && !!cache.finalizar;
    return { comecar: comecar, decupar: decupar, montar: montar,
             refinar: refinar, finalizar: finalizar };
  }

  // R2 — voltar = editar: reconstrói o rascunho do wizard Começar A PARTIR do
  // setup gravado (nada de re-escanear nem zerar). base = o wizFresh() de quem
  // chama (defaults); campos ausentes no setup ficam nos defaults do base.
  // deSetup=true marca o wizard "preenchido": passos navegáveis nos 2 sentidos
  // e o passo 1 não exige re-scan (a bin salva já prova o material lido).
  function wizDoSetup(setup, base) {
    var w = base || {};
    setup = setup || {};
    if (setup.origem && setup.origem.binNodeId) {
      w.modo = "bin";
      w.bin = { nodeId: setup.origem.binNodeId, nome: setup.origem.binNome || "",
                caminho: setup.origem.binCaminho || setup.origem.binNome || "" };
    }
    if (setup.orientacao) { w.orient = setup.orientacao; }
    var W = Number(setup.w) || 0, H = Number(setup.h) || 0;
    if (W > 0 && H > 0) {
      var hi = Math.max(W, H), lo = Math.min(W, H);
      if (hi === 3840 && lo === 2160) { w.resol = "4K"; }
      else if (hi === 1920 && lo === 1080) { w.resol = "1080p"; }
      else { w.resol = "custom"; w.customW = W; w.customH = H; }
      w.resolTocada = true;              // a escolha salva manda; o scan não sobrescreve
    }
    if (Number(setup.fps) > 0) { w.fpsMode = "outro"; w.fpsCustom = Number(setup.fps); }
    if (setup.tem_fala != null) { w.temFala = !!setup.tem_fala; }
    if (setup.tem_musica != null) { w.temMusica = !!setup.tem_musica; }
    if (setup.proxies != null) { w.proxies = !!setup.proxies; }
    if (setup.seqNome) {
      w.seqCriada = { nome: setup.seqNome, w: W || null, h: H || null,
                      fps: Number(setup.fps) || null, reusada: true };
    }
    w.passo = 1;
    w.deSetup = true;
    return w;
  }

  // R4 — resíduo com validade: todo rascunho/pendência/falha persistida tem
  // prazo de vida. 48h a partir do carimbo; SEM carimbo (dado legado) não
  // mata — o carimbo nasce na próxima gravação e o relógio começa dali.
  var VALIDADE_RESIDUO_MS = 48 * 60 * 60 * 1000;
  function residuoVencido(criadoEm, agoraMs) {
    criadoEm = Number(criadoEm);
    if (!(criadoEm > 0)) { return false; }
    return (Number(agoraMs) - criadoEm) > VALIDADE_RESIDUO_MS;
  }

  // R4 — rascunho com dono: a oferta de "continuar de onde parei" só vale no
  // MESMO projeto e dentro da validade. Rascunho legado sem carimbo continua
  // valendo (ele mora no arquivo do próprio projeto); dono DIFERENTE nunca.
  function rascunhoAproveitavel(ras, projetoId, agoraMs) {
    if (!ras || !(ras.passo >= 2) || !ras.musica || !ras.musica.path) { return false; }
    if (ras.projetoId && projetoId && ras.projetoId !== projetoId) { return false; }
    if (residuoVencido(ras.criadoEm, agoraMs)) { return false; }
    return true;
  }

  // O stepper continua sendo navegação. Autorização de ação vem do store e
  // sempre retorna o que falta junto da resolução no ponto de uso.
  function resolverCapacidade(nome, contextoHost) {
    if (VIBE.projectStore && typeof VIBE.projectStore.resolverCapacidade === "function") {
      return VIBE.projectStore.resolverCapacidade(nome, contextoHost || {});
    }
    return {
      capacidade: String(nome || ""), ok: false,
      faltando: ["memória do projeto"],
      acaoInline: null
    };
  }

  // Um único portão responde à pergunta "posso confiar nesta batida?".
  // A análise automática só passa com o sim literal do motor; TAP/BPM digitado
  // passa porque a decisão veio do editor, não de uma sugestão numérica.
  function confiancaBatida(analise, manual) {
    analise = analise || {};
    var bpm = Number(analise.bpm_sugerido || analise.sugestao ||
      analise.bpm_bruto || analise.bpm || 0);
    if (manual === true && bpm > 0) {
      return { ok: true, origem: "editor", bpm: bpm, motivo: "" };
    }
    if (analise.batida_confiavel === true && bpm > 0) {
      return { ok: true, origem: "motor", bpm: bpm, motivo: "" };
    }
    return { ok: false, origem: "motor", bpm: 0,
      motivo: String(analise.aviso || analise.motivo ||
        "não achei batida confiável") };
  }

  VIBE.portao = { insistir: insistir, derivarFeitas: derivarFeitas,
                  wizDoSetup: wizDoSetup,
                  residuoVencido: residuoVencido,
                  rascunhoAproveitavel: rascunhoAproveitavel,
                  confiancaBatida: confiancaBatida,
                  resolverCapacidade: resolverCapacidade,
                  VALIDADE_RESIDUO_MS: VALIDADE_RESIDUO_MS };
})();
