/* DECUPA.VIDEO v4 — diretor-snapshot.js
   Uma leitura por sequência para tudo que o Diretor consome. Os campos antigos
   continuam existindo somente como entrada de migração e espelho de escrita. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var CAMPOS = ["sequenceId", "fonte", "origem", "musica", "markers", "ordem", "receita",
    "ousadia", "efeitos", "fala", "pedido", "acabamento", "qualidade", "destino"];

  function str(v) { return v == null ? "" : String(v); }
  function lista(v) { return Object.prototype.toString.call(v) === "[object Array]" ? v : []; }
  function objeto(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function copia(v) {
    if (v === undefined) { return undefined; }
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }
  function numero(v) {
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function normalizarOrigem(v) { return v === "markers" ? "markers" : "musica"; }
  function contexto(ctx) {
    if (typeof ctx === "string" || typeof ctx === "number") {
      return { sequenceId: str(ctx) };
    }
    ctx = objeto(ctx) ? ctx : {};
    return {
      sequenceId: str(ctx.sequenceId || ctx.sequenceID),
      mem: objeto(ctx.mem) ? ctx.mem : null,
      personalizado: ctx.personalizado === true,
      qualidade: ctx.qualidade,
      destino: ctx.destino
    };
  }
  function memoria(ctx) {
    if (ctx.mem) { return ctx.mem; }
    try {
      return VIBE.ponte && VIBE.ponte.lerMemoria ? (VIBE.ponte.lerMemoria() || {}) : {};
    } catch (e) { return {}; }
  }
  function projeto(mem) {
    try {
      if (VIBE.projectStore && VIBE.projectStore.lerProjeto) {
        return VIBE.projectStore.lerProjeto() || mem || {};
      }
    } catch (e) {}
    return mem || {};
  }
  function ativo(secao) {
    var id = secao && secao.activeId;
    return id && secao.byId ? (secao.byId[id] || null) : null;
  }
  function rascunho(proj) { return ativo(proj && proj.directorDrafts); }
  function origemMigrada(mem, sequenceId) {
    var musica = mem && mem.produzir && mem.produzir.musica;
    var porSequencia = musica && musica.porSequencia;
    var marca = porSequencia && porSequencia[sequenceId];
    var regua = str(marca && marca.regua);
    if (regua === "markers") { return "markers"; }
    if (regua === "auto") { return "musica"; }
    return str(marca && marca.destrave) === "markers" ? "markers" : "";
  }
  function configAtual() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.diretorConfigAtual) {
        return VIBE.montagemUI.diretorConfigAtual() || {};
      }
    } catch (e) {}
    return {};
  }
  function origemAtual(draft, mem, ctx) {
    var porSequencia = objeto(mem && mem.diretorCutOriginPorSequencia) ?
      mem.diretorCutOriginPorSequencia : {};
    var migrada = ctx.sequenceId && !porSequencia[ctx.sequenceId] ?
      origemMigrada(mem, ctx.sequenceId) : "";
    var draftEfetivo = draft;
    if (migrada) {
      draftEfetivo = copia(draft) || {};
      draftEfetivo.cutOrigin = migrada;
    }
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.origemInicialDiretor) {
        return normalizarOrigem(VIBE.montagemUI.origemInicialDiretor(
          draftEfetivo || null, mem, ctx.sequenceId, ctx.personalizado));
      }
    } catch (e) {}
    var legado = ctx.sequenceId ? porSequencia[ctx.sequenceId] : "";
    if (legado === "markers" || legado === "musica") { return legado; }
    if (migrada) { return migrada; }
    legado = draft && draft.cutOrigin;
    if (legado === "markers" || legado === "musica") { return legado; }
    return normalizarOrigem(mem && mem.diretorCutOrigin);
  }
  function gradeDaSequencia(proj, sequenceId, soundtrackId) {
    var sec = proj && proj.beatGrids, ids = lista(sec && sec.activeIds), i, grade;
    if (!ids.length && sec && sec.byId) { ids = Object.keys(sec.byId); }
    for (i = 0; i < ids.length; i++) {
      grade = sec.byId && sec.byId[ids[i]];
      if (!grade || str(grade.sequenceId) !== sequenceId) { continue; }
      if (!soundtrackId || !grade.soundtrackId || str(grade.soundtrackId) === soundtrackId) {
        return copia(grade);
      }
    }
    return null;
  }
  function musicaAtual(proj, sequenceId) {
    var faixa = ativo(proj && proj.soundtracks);
    var grade = gradeDaSequencia(proj, sequenceId, str(faixa && faixa.id));
    return {
      faixa: faixa ? copia(faixa) : null,
      trecho: { inicio: faixa ? numero(faixa.sourceIn) : null,
        fim: faixa ? numero(faixa.sourceOut) : null },
      analise: faixa && faixa.analise != null ? copia(faixa.analise) : null,
      grade: grade
    };
  }
  function pertence(cam, sequenceId) {
    var vinculo = str(cam && (cam.sequenceId || cam.sequenceID ||
      (cam.realizacao && cam.realizacao.sequenceId)));
    return !vinculo || vinculo === sequenceId;
  }
  function markersAtuais(mem, sequenceId) {
    var cams = lista(mem && mem.camadas), ids = [], tempos = [], i, j, cam, t;
    for (i = 0; i < cams.length; i++) {
      cam = cams[i] || {};
      if (cam.tipoGrade !== "markers" || !pertence(cam, sequenceId)) { continue; }
      ids.push(str(cam.id));
      for (j = 0; j < lista(cam.cutTimes).length; j++) {
        t = numero(cam.cutTimes[j]);
        if (t != null && tempos.indexOf(t) < 0) { tempos.push(t); }
      }
    }
    tempos.sort(function (a, b) { return a - b; });
    return { quantidade: tempos.length, proveniencia: tempos.length ? "markers" : "nenhuma",
      cutTimes: tempos, camadas: ids };
  }
  function ordemAtual(cfg, receita) {
    try {
      if (VIBE.diretorArgs && VIBE.diretorArgs.normalizarOrdem) {
        return VIBE.diretorArgs.normalizarOrdem({ ordem: cfg.ordem ||
          (cfg.criativo && cfg.criativo.ordem) || (receita && receita.order),
          criativo: cfg.criativo || { cronologico: receita && receita.chronological === true } });
      }
    } catch (e) {}
    return cfg.criativo && cfg.criativo.cronologico === true ? "cronologica" : "ia";
  }
  function receitaAtual(cfg, draft, proj) {
    var recipes = proj && proj.recipes;
    if (draft && draft.recipeId && recipes && recipes.byId && recipes.byId[draft.recipeId]) {
      return recipes.byId[draft.recipeId].creativeEnabled === false ? null :
        copia(recipes.byId[draft.recipeId]);
    }
    return cfg.criativo && cfg.criativo.ligado === true && cfg.criativo.receita != null ?
      copia(cfg.criativo.receita) : null;
  }
  function falaAtual(cfg, draft, proj) {
    var fala = objeto(cfg.fala) ? cfg.fala : {};
    var speech = draft && draft.speechLayerId && proj && proj.speechLayers &&
      proj.speechLayers.byId ? proj.speechLayers.byId[draft.speechLayerId] : null;
    var fonte = str(fala.fonte || (cfg.falaExistente ? "timeline" : "") ||
      (speech && speech.mode === "existingTimeline" ? "timeline" :
        (speech ? "roteiro" : "")));
    if (!fonte && fala.ligado === true) { fonte = "roteiro"; }
    return { fonte: fonte || "nenhuma", papel: str(cfg.falaPapel ||
      (speech && speech.role)) || "off" };
  }
  function acabamentoAtual(cfg) {
    if (cfg.acabamento != null) { return copia(cfg.acabamento); }
    var fx = objeto(cfg.efeitos) ? cfg.efeitos : {};
    if (fx.correcao === true || fx.grading === true) {
      return { correcao: fx.correcao === true, grading: fx.grading === true };
    }
    return "padrao";
  }
  function qualidadeAtual(ctx, mem, cfg) {
    var proxies = mem && mem.produzir && mem.produzir.proxies;
    return str(ctx.qualidade || cfg.qualidade || (proxies && proxies.qualidade)) || "padrao";
  }
  function destinoAtual(ctx, mem, cfg) {
    var produzir = mem && mem.produzir;
    return str(ctx.destino || cfg.destino || (produzir && produzir.destino)) || "timeline";
  }

  function resolver(entrada) {
    var ctx = contexto(entrada), mem = memoria(ctx), proj = projeto(mem);
    var draft = rascunho(proj), cfg = configAtual(), efeitos = objeto(cfg.efeitos) ? cfg.efeitos : {};
    var receita = receitaAtual(cfg, draft, proj);
    var ousadiaBruta = cfg.criativo && cfg.criativo.ousadia != null ?
      cfg.criativo.ousadia : (receita && receita.boldness);
    var ousadia = ousadiaBruta == null ? NaN : Number(ousadiaBruta);
    var efeitosLigados = efeitos.ligado != null ? efeitos.ligado === true :
      !!(draft && draft.effects && draft.effects.enabled === true);
    var efeitosPermitidos = efeitos.permitidos != null ? efeitos.permitidos :
      (draft && draft.effects && draft.effects.selected);
    var snapshot = {
      sequenceId: ctx.sequenceId,
      fonte: str(cfg.fonte || (draft && draft.source)) || "memoria",
      origem: origemAtual(draft, mem, ctx),
      musica: musicaAtual(proj, ctx.sequenceId),
      markers: markersAtuais(mem, ctx.sequenceId),
      ordem: ordemAtual(cfg, receita),
      receita: receita,
      ousadia: isFinite(ousadia) ? Math.max(0, Math.min(1, ousadia)) : 0.5,
      efeitos: { ligado: efeitosLigados,
        permitidos: lista(efeitosPermitidos).slice() },
      fala: falaAtual(cfg, draft, proj),
      pedido: str(cfg.textoPedido || (draft && draft.request)),
      acabamento: acabamentoAtual(cfg),
      qualidade: qualidadeAtual(ctx, mem, cfg),
      destino: destinoAtual(ctx, mem, cfg)
    };
    try {
      Object.defineProperty(snapshot, "_pedido", { enumerable: false, value: {
        modo: str(cfg.modo || (draft && draft.mode)) || "batida",
        multi: str(cfg.multi) || "regiao", estilo: str(cfg.estilo || (draft && draft.rhythm)) || "padrao",
        narrativa: str(cfg.narrativa || (draft && draft.narrative)) || "arco",
        cpm: cfg.cpm != null ? cfg.cpm : (draft && draft.cpm),
        corte: str(cfg.corte || (draft && draft.cutPosition))
      } });
      Object.defineProperty(snapshot, "_diretor", { enumerable: false, value: cfg });
    } catch (ePedido) { snapshot._pedido = {}; snapshot._diretor = cfg; }
    return snapshot;
  }

  function misturar(base, patch) {
    var out = {}, k;
    for (k in (base || {})) { if (base.hasOwnProperty(k)) { out[k] = copia(base[k]); } }
    for (k in (patch || {})) { if (patch.hasOwnProperty(k)) { out[k] = copia(patch[k]); } }
    return out;
  }
  function patchDoRascunho(sequenceId, patch) {
    var atual = resolver(sequenceId), dados = {};
    if (patch.hasOwnProperty("pedido")) { dados.request = str(patch.pedido); }
    if (patch.hasOwnProperty("fonte")) { dados.source = str(patch.fonte) || "memoria"; }
    if (patch.hasOwnProperty("efeitos")) {
      dados.effects = { enabled: patch.efeitos && patch.efeitos.ligado === true,
        selected: lista(patch.efeitos && patch.efeitos.permitidos).slice() };
      if (objeto(patch.acabamento)) {
        dados.effects.colorCorrection = patch.acabamento.correcao === true;
        dados.effects.grading = patch.acabamento.grading === true;
      }
    }
    if (patch.hasOwnProperty("receita") || patch.hasOwnProperty("ousadia") ||
        patch.hasOwnProperty("ordem")) {
      var receita = objeto(atual.receita) ? atual.receita : {};
      if (patch.hasOwnProperty("receita")) {
        if (objeto(patch.receita)) { receita = misturar(receita, patch.receita); }
        else { receita.recipeKey = str(patch.receita); }
      }
      if (patch.hasOwnProperty("ousadia")) { receita.boldness = Number(patch.ousadia); }
      if (patch.hasOwnProperty("ordem")) {
        receita.order = str(patch.ordem) || "ia";
        receita.chronological = receita.order === "cronologica";
      }
      dados.recipe = receita;
    }
    if (patch.hasOwnProperty("fala")) {
      dados.speech = { mode: patch.fala && patch.fala.fonte === "timeline" ?
        "existingTimeline" : "script", role: str(patch.fala && patch.fala.papel) || "off" };
    }
    return dados;
  }
  function gravar(sequenceId, patch) {
    sequenceId = str(sequenceId);
    patch = objeto(patch) ? patch : {};
    var store = VIBE.projectStore;
    if (!store) { throw new Error("A memória do projeto ainda não carregou."); }
    if (patch.hasOwnProperty("origem")) {
      if (!store.salvarOrigemCortes) { throw new Error("Não consegui guardar a origem dos cortes."); }
      store.salvarOrigemCortes(sequenceId, normalizarOrigem(patch.origem));
    }
    var dados = patchDoRascunho(sequenceId, patch);
    if (Object.keys(dados).length) {
      if (!store.salvarRascunhoDiretor) { throw new Error("Não consegui guardar o pedido do Diretor."); }
      store.salvarRascunhoDiretor(dados);
    }
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.esquecerConfigDiretor) {
        VIBE.montagemUI.esquecerConfigDiretor();
      }
    } catch (e) {}
    return resolver(sequenceId);
  }

  function args(snapshot, extras) {
    snapshot = objeto(snapshot) ? snapshot : resolver("");
    extras = objeto(extras) ? extras : {};
    if (!VIBE.diretorArgs || !VIBE.diretorArgs.montar) {
      throw new Error("O gerador do Diretor ainda não carregou.");
    }
    var base = snapshot._pedido || {};
    var pedido = misturar(base, extras);
    pedido.fonte = str(extras.fonte) || snapshot.fonte;
    pedido.origem = extras.origem === "markers" || extras.origem === "musica" ?
      extras.origem : snapshot.origem;
    pedido.multi = pedido.origem === "markers" ? "regiao" : "musica";
    pedido.ordem = str(extras.ordem) || snapshot.ordem;
    pedido.efeitos = objeto(extras.efeitos) ? copia(extras.efeitos) : copia(snapshot.efeitos);
    var criativo = objeto(extras.criativo) ? copia(extras.criativo) : {};
    if (criativo.ligado == null) { criativo.ligado = snapshot.receita != null; }
    if (!criativo.receitaCaminho) {
      criativo.receitaCaminho = str(extras.receitaCaminho ||
        (snapshot.receita && snapshot.receita.caminho));
    }
    if (criativo.ousadia == null) { criativo.ousadia = snapshot.ousadia; }
    if (criativo.cronologico == null) {
      criativo.cronologico = pedido.ordem === "cronologica";
    }
    pedido.criativo = criativo;
    return VIBE.diretorArgs.montar(pedido);
  }

  VIBE.diretorSnapshot = { resolver: resolver, gravar: gravar, args: args,
    CAMPOS: CAMPOS.slice() };
})();
