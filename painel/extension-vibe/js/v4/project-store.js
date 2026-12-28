/* DECUPA.VIDEO v4 — project-store.js
   Adaptador fino sobre vibe_projeto.json. O JSON guarda intenção durável; o
   Premiere continua dono da realização viva. A leitura traduz legado sem
   escrever. A primeira transação explícita persiste o schema v2 e mantém os
   campos antigos para os leitores de compatibilidade. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var SCHEMA_VERSION = 2;

  function lista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function objeto(v) {
    return !!v && typeof v === "object" && !lista(v);
  }
  function copiar(v) {
    if (v === undefined) { return undefined; }
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }
  function mesclar(base, patch) {
    if (!objeto(patch)) { return base; }
    for (var k in patch) {
      if (!patch.hasOwnProperty(k)) { continue; }
      var v = patch[k];
      if (objeto(v) && objeto(base[k])) { mesclar(base[k], v); }
      else { base[k] = copiar(v); }
    }
    return base;
  }
  function inteiro(v, padrao) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : padrao;
  }
  function numeroOuNulo(v) {
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function texto(v) { return v == null ? "" : String(v); }

  function ordenar(v) {
    var i, k, ks, out;
    if (lista(v)) {
      out = [];
      for (i = 0; i < v.length; i++) { out.push(ordenar(v[i])); }
      return out;
    }
    if (!objeto(v)) { return v; }
    out = {};
    ks = Object.keys(v).sort();
    for (i = 0; i < ks.length; i++) {
      k = ks[i]; out[k] = ordenar(v[k]);
    }
    return out;
  }
  function hash(v) {
    var s = JSON.stringify(ordenar(v)), h = 2166136261, i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    s = (h >>> 0).toString(16);
    while (s.length < 8) { s = "0" + s; }
    return s;
  }
  function idDeterministico(tipo, semente) {
    return tipo + "_" + hash(semente);
  }
  function congelar(v) {
    var ks, i;
    if (!v || typeof v !== "object" || !Object.freeze ||
        (Object.isFrozen && Object.isFrozen(v))) { return v; }
    ks = Object.keys(v);
    for (i = 0; i < ks.length; i++) { congelar(v[ks[i]]); }
    try { Object.freeze(v); } catch (e) {}
    return v;
  }

  function colecaoUnica() { return { byId: {}, activeId: null }; }
  function colecaoMultipla() { return { byId: {}, activeIds: [] }; }
  function schemaVazio() {
    return {
      schemaVersion: SCHEMA_VERSION,
      revision: 0,
      soundtracks: colecaoUnica(),
      beatGrids: colecaoMultipla(),
      sourceSelections: colecaoUnica(),
      decupagemProfiles: colecaoUnica(),
      recipes: colecaoUnica(),
      directorDrafts: colecaoUnica(),
      speechLayers: colecaoUnica(),
      editPlans: colecaoUnica(),
      hostBindings: { sequences: {}, grids: {}, trackItems: {}, editingTarget: null },
      fila: { versao: 1, pausada: false, trabalhos: [] }
    };
  }
  function secaoAusente(mem, nome) {
    return !objeto(mem && mem[nome]);
  }
  function musicaLegada(mem) {
    var cams = lista(mem.camadas) ? mem.camadas : [], i, cam, mus, p;
    for (i = 0; i < cams.length; i++) {
      cam = objeto(cams[i]) ? cams[i] : {};
      mus = objeto(cam.musica) ? cam.musica : {};
      p = texto(cam.fonteAudio || mus.path);
      if (p) { return { path: p, provenance: "legacyCamadas" }; }
    }
    mus = objeto(mem.gradeAssistente) && objeto(mem.gradeAssistente.musica) ?
      mem.gradeAssistente.musica : null;
    p = texto(mus && (mus.path || mus.caminho));
    if (p) { return { path: p, provenance: "legacyGradeDraft" }; }
    mus = objeto(mem.briefing) && objeto(mem.briefing.musica) ? mem.briefing.musica : null;
    p = texto(mus && (mus.path || mus.caminho));
    return p ? { path: p, provenance: "legacyBriefing" } : null;
  }
  function migrarTrilha(mem, patch) {
    if (!secaoAusente(mem, "soundtracks")) { return null; }
    var sec = colecaoUnica(), mus = musicaLegada(mem), id;
    if (mus) {
      id = idDeterministico("soundtrack", { sourcePath: mus.path });
      sec.byId[id] = {
        id: id, revision: 1, sourcePath: mus.path, sourceIn: null, sourceOut: null,
        provenance: mus.provenance
      };
      sec.activeId = id;
    }
    patch.soundtracks = sec;
    return sec.activeId;
  }
  function migrarGrades(mem, patch, soundtrackId) {
    if (!secaoAusente(mem, "beatGrids")) { return; }
    var sec = colecaoMultipla(), cams = lista(mem.camadas) ? mem.camadas : [];
    var i, cam, id, mus, drops, tempos, j, t;
    for (i = 0; i < cams.length; i++) {
      cam = objeto(cams[i]) ? cams[i] : {};
      mus = objeto(cam.musica) ? cam.musica : {};
      id = idDeterministico("beatGrid", {
        legacyId: texto(cam.id), bpm: numeroOuNulo(cam.bpm),
        firstBeat: numeroOuNulo(cam.primeiraBatida), soundtrackId: soundtrackId
      });
      drops = lista(mus.drops) ? mus.drops :
        (mus.drop_s != null ? [mus.drop_s] : []);
      tempos = [];
      for (j = 0; j < drops.length; j++) {
        t = numeroOuNulo(objeto(drops[j]) ? drops[j].t : drops[j]);
        if (t != null && t >= 0) { tempos.push(t); }
      }
      sec.byId[id] = {
        id: id, revision: 1, soundtrackId: soundtrackId,
        sequenceId: texto(cam.sequenceId || cam.sequenceID ||
          (cam.realizacao && cam.realizacao.sequenceId) || cam.clipeMusicaSequenceId),
        bpm: numeroOuNulo(cam.bpm), firstBeat: numeroOuNulo(cam.primeiraBatida),
        dropTimes: tempos, state: "saved", provenance: "legacyCamadas",
        legacyLayerId: texto(cam.id)
      };
      sec.activeIds.push(id);
    }
    if (!sec.activeIds.length && objeto(mem.gradeAssistente) &&
        inteiro(mem.gradeAssistente.passo, 0) > 0) {
      cam = mem.gradeAssistente;
      id = idDeterministico("beatGrid", {
        draft: true, bpm: numeroOuNulo(cam.bpm),
        firstBeat: numeroOuNulo(cam.primeiraBatida), soundtrackId: soundtrackId
      });
      sec.byId[id] = {
        id: id, revision: 1, soundtrackId: soundtrackId,
        bpm: numeroOuNulo(cam.bpm), firstBeat: numeroOuNulo(cam.primeiraBatida),
        dropTimes: [], state: "draft", provenance: "legacyGradeDraft"
      };
      sec.activeIds.push(id);
    }
    patch.beatGrids = sec;
  }
  function referenciaFonte(v) {
    if (typeof v === "string") { return { kind: "legacyEvent", legacyKey: v }; }
    if (!objeto(v)) { return null; }
    if (v.id != null) { return { kind: "legacyEvent", legacyKey: texto(v.id) }; }
    if (v.nome != null) { return { kind: "legacyEvent", legacyKey: texto(v.nome) }; }
    if (v.manifesto != null) { return { kind: "manifest", path: texto(v.manifesto) }; }
    return null;
  }
  function migrarSelecao(mem, patch) {
    if (!secaoAusente(mem, "sourceSelections")) { return; }
    var sec = colecaoUnica(), marcados = lista(mem.eventos_marcados) ?
      mem.eventos_marcados : [], refs = [], i, ref, id;
    for (i = 0; i < marcados.length; i++) {
      ref = referenciaFonte(marcados[i]); if (ref) { refs.push(ref); }
    }
    if (refs.length) {
      id = idDeterministico("sourceSelection", refs);
      sec.byId[id] = {
        id: id, revision: 1, sourceRefs: refs, provenance: "legacyEvents"
      };
      sec.activeId = id;
    }
    patch.sourceSelections = sec;
  }
  function migrarDiretor(mem, patch) {
    var temCriativo = objeto(mem.diretorCriativo), temEfeitos = objeto(mem.diretorEfeitos);
    var recipeId = null, draftId, sec;
    if (secaoAusente(mem, "recipes")) {
      sec = colecaoUnica();
      if (temCriativo || temEfeitos) {
        recipeId = idDeterministico("recipe", {
          creativeKey: temCriativo ? texto(mem.diretorCriativo.receita) : "",
          hasCreative: temCriativo, hasEffects: temEfeitos
        });
        sec.byId[recipeId] = {
          id: recipeId, revision: 1, recipeKey: temCriativo ?
            texto(mem.diretorCriativo.receita) : "", provenance: "legacyDirector",
          legacyRefs: (temCriativo ? ["diretorCriativo"] : []).concat(
            temEfeitos ? ["diretorEfeitos"] : [])
        };
        sec.activeId = recipeId;
      }
      patch.recipes = sec;
    } else if (mem.recipes && mem.recipes.activeId) {
      recipeId = texto(mem.recipes.activeId);
    }
    if (secaoAusente(mem, "directorDrafts")) {
      sec = colecaoUnica();
      if (recipeId || temCriativo || temEfeitos) {
        draftId = idDeterministico("directorDraft", { recipeId: recipeId || "legacy" });
        sec.byId[draftId] = {
          id: draftId, revision: 1, recipeId: recipeId, request: null,
          provenance: "legacyDirector"
        };
        sec.activeId = draftId;
      }
      patch.directorDrafts = sec;
    }
  }
  function migrarFala(mem, patch) {
    if (!secaoAusente(mem, "speechLayers")) { return; }
    var sec = colecaoUnica(), b = objeto(mem.briefing) ? mem.briefing : {};
    var ref = objeto(b.falasMarcadas) ? texto(b.falasMarcadas.referencia) : "", id;
    if (!ref && objeto(mem.falas_marcadas) && Object.keys(mem.falas_marcadas).length) {
      ref = "falas_marcadas";
    }
    if (ref) {
      id = idDeterministico("speechLayer", { legacyRef: ref });
      sec.byId[id] = {
        id: id, revision: 1, mode: "legacy", legacySourceRef: ref,
        provenance: "legacyBriefing"
      };
      sec.activeId = id;
    }
    patch.speechLayers = sec;
  }
  function migrarLegado(mem) {
    mem = objeto(mem) ? mem : {};
    var patch = { schemaVersion: SCHEMA_VERSION }, soundtrackId;
    soundtrackId = migrarTrilha(mem, patch);
    if (!soundtrackId && mem.soundtracks) { soundtrackId = texto(mem.soundtracks.activeId) || null; }
    migrarGrades(mem, patch, soundtrackId);
    migrarSelecao(mem, patch);
    if (secaoAusente(mem, "decupagemProfiles")) {
      patch.decupagemProfiles = colecaoUnica();
    }
    migrarDiretor(mem, patch);
    migrarFala(mem, patch);
    if (secaoAusente(mem, "editPlans")) { patch.editPlans = colecaoUnica(); }
    if (secaoAusente(mem, "hostBindings")) {
      patch.hostBindings = { sequences: {}, grids: {}, trackItems: {}, editingTarget: null };
    }
    if (secaoAusente(mem, "fila")) {
      patch.fila = { versao: 1, pausada: false, trabalhos: [] };
    }
    return patch;
  }

  function normalizarColecoes(projeto) {
    var unicas = ["soundtracks", "sourceSelections", "decupagemProfiles", "recipes", "directorDrafts",
      "speechLayers", "editPlans"], i, nome, sec;
    for (i = 0; i < unicas.length; i++) {
      nome = unicas[i]; sec = objeto(projeto[nome]) ? projeto[nome] : colecaoUnica();
      if (!objeto(sec.byId)) { sec.byId = {}; }
      sec.activeId = sec.activeId == null ? null : texto(sec.activeId);
      projeto[nome] = sec;
    }
    sec = objeto(projeto.beatGrids) ? projeto.beatGrids : colecaoMultipla();
    if (!objeto(sec.byId)) { sec.byId = {}; }
    if (!lista(sec.activeIds)) { sec.activeIds = []; }
    projeto.beatGrids = sec;
    sec = objeto(projeto.hostBindings) ? projeto.hostBindings : {};
    if (!objeto(sec.sequences)) { sec.sequences = {}; }
    if (!objeto(sec.grids)) { sec.grids = {}; }
    if (!objeto(sec.trackItems)) { sec.trackItems = {}; }
    if (!objeto(sec.editingTarget) || !texto(sec.editingTarget.sequenceId)) {
      sec.editingTarget = null;
    } else {
      sec.editingTarget = {
        sequenceId: texto(sec.editingTarget.sequenceId),
        sequenceName: texto(sec.editingTarget.sequenceName),
        provenance: texto(sec.editingTarget.provenance) || "user"
      };
    }
    projeto.hostBindings = sec;
    sec = objeto(projeto.fila) ? projeto.fila : {};
    sec.versao = inteiro(sec.versao, 1) || 1;
    sec.pausada = sec.pausada === true;
    if (!lista(sec.trabalhos)) { sec.trabalhos = []; }
    projeto.fila = sec;
  }
  function normalizar(mem, imutavel) {
    var projeto = schemaVazio();
    mesclar(projeto, objeto(mem) ? mem : {});
    mesclar(projeto, migrarLegado(objeto(mem) ? mem : {}));
    projeto.schemaVersion = SCHEMA_VERSION;
    projeto.revision = inteiro(projeto.revision, 0);
    normalizarColecoes(projeto);
    return imutavel === false ? projeto : congelar(projeto);
  }
  function lerProjeto() {
    var ponte = VIBE.ponte, mem = {};
    try { mem = ponte && ponte.lerMemoria ? (ponte.lerMemoria() || {}) : {}; }
    catch (e) { mem = {}; }
    return normalizar(mem, true);
  }

  function validarPlanos(patch) {
    var sec = patch && patch.editPlans, mapa = sec && sec.byId, id, plan, proibidos, i;
    if (!objeto(mapa)) { return; }
    proibidos = ["soundtrack", "beatGrid", "sourceSelection", "recipe", "speechLayer"];
    for (id in mapa) {
      if (!mapa.hasOwnProperty(id)) { continue; }
      plan = mapa[id];
      if (!objeto(plan)) { throw new Error("O plano de edição precisa ser um objeto de referências."); }
      for (i = 0; i < proibidos.length; i++) {
        if (objeto(plan[proibidos[i]])) {
          throw new Error("O plano de edição guarda IDs de referência, não cópias das entidades.");
        }
      }
      if (plan.beatGridIds != null && !lista(plan.beatGridIds)) {
        throw new Error("A grade do plano precisa ser uma lista de IDs.");
      }
    }
  }
  function transacionar(mutador) {
    if (typeof mutador !== "function") {
      throw new Error("Informe a alteração que deve ser salva no projeto.");
    }
    var ponte = VIBE.ponte;
    if (!ponte || typeof ponte.lerMemoria !== "function" ||
        typeof ponte.salvarMemoria !== "function") {
      throw new Error("Não consegui acessar a memória deste projeto.");
    }
    function preparar(mem) {
      mem = objeto(mem) ? mem : {};
      var atual = normalizar(mem, true), mudanca = mutador(atual), patch;
      if (mudanca == null) { mudanca = {}; }
      if (!objeto(mudanca)) { throw new Error("A alteração do projeto precisa ser um patch aditivo."); }
      validarPlanos(mudanca);
      patch = migrarLegado(mem);
      mesclar(patch, mudanca);
      patch.schemaVersion = SCHEMA_VERSION;
      patch.revision = inteiro(atual.revision, 0) + 1;
      return patch;
    }
    var salvo;
    if (typeof ponte.transacionarMemoria === "function") {
      salvo = ponte.transacionarMemoria(preparar);
    } else {
      salvo = ponte.salvarMemoria(preparar(ponte.lerMemoria() || {}));
    }
    return normalizar(salvo || {}, true);
  }

  // A escolha feita em "Eventos usados" e uma entidade referencial do projeto.
  // O espelho eventos_marcados continua recebendo escrita por dois ciclos para
  // os consumidores legados. Trocar a escolha NUNCA muda o acervo ativo.
  function prepararFontes(descritores) {
    var refs = [], nomes = [], vistos = {}, i, d, nome, caminho, sourceId, chave, ref;
    descritores = lista(descritores) ? descritores : [];
    for (i = 0; i < descritores.length; i++) {
      d = objeto(descritores[i]) ? descritores[i] : {};
      nome = texto(d.nome).replace(/^\s+|\s+$/g, "");
      caminho = texto(d.manifesto).replace(/^\s+|\s+$/g, "");
      sourceId = texto(d.id || caminho || nome).replace(/^\s+|\s+$/g, "");
      if (!sourceId && !caminho && !nome) { continue; }
      chave = (sourceId || caminho || nome).replace(/\\/g, "/").toLowerCase();
      if (vistos[chave]) { continue; }
      vistos[chave] = 1;
      if (caminho) {
        ref = { kind: "manifest", sourceId: sourceId || caminho,
          name: nome, path: caminho };
      } else {
        ref = { kind: "legacyEvent", sourceId: sourceId || nome,
          name: nome, legacyKey: sourceId || nome };
      }
      refs.push(ref);
      if (nome) { nomes.push(nome); }
    }
    return { refs: refs, nomes: nomes };
  }

  function salvarSelecaoFontes(descritores) {
    var preparado = prepararFontes(descritores);
    return transacionar(function (projeto) {
      var byId = copiar((projeto.sourceSelections || {}).byId) || {}, patch;
      var id = null, anterior, entidade;
      if (preparado.refs.length) {
        id = idDeterministico("sourceSelection", preparado.refs);
        anterior = objeto(byId[id]) ? byId[id] : {};
        entidade = {
          id: id,
          revision: inteiro(anterior.revision, 0) + 1,
          sourceRefs: copiar(preparado.refs),
          provenance: "takes"
        };
        byId[id] = entidade;
      }
      patch = {
        sourceSelections: { byId: byId, activeId: id },
        eventos_marcados: preparado.nomes.slice()
      };
      var drafts = copiar(projeto.directorDrafts) || colecaoUnica();
      var draftId = texto(drafts.activeId);
      var draft = draftId && objeto(drafts.byId[draftId]) ? copiar(drafts.byId[draftId]) : null;
      if (draft && texto(draft.sourceSelectionId) !== texto(id)) {
        draft.revision = inteiro(draft.revision, 0) + 1;
        draft.sourceSelectionId = id;
        draft.confirmedInterpretation = null;
        drafts.byId[draftId] = draft;
        patch.directorDrafts = drafts;
      }
      return patch;
    });
  }

  // A sequência escolhida no topo de Montar é uma preferência do projeto,
  // separada de setup.seqEdicao (a EDIÇÃO A criada pelo fluxo). O ID é a
  // identidade; o nome é apenas o rótulo que pode mudar no Premiere.
  function alvoMontagemAtual() {
    var projeto = lerProjeto(), alvo = projeto.hostBindings && projeto.hostBindings.editingTarget;
    return alvo && texto(alvo.sequenceId) ? congelar(copiar(alvo)) : null;
  }
  function salvarAlvoMontagem(alvo) {
    alvo = objeto(alvo) ? alvo : {};
    var sequenceId = texto(alvo.sequenceId);
    if (!sequenceId) { throw new Error("Escolha uma sequência válida para a montagem."); }
    return transacionar(function () {
      return { hostBindings: { editingTarget: {
        sequenceId: sequenceId,
        sequenceName: texto(alvo.sequenceName),
        provenance: texto(alvo.provenance) || "user"
      } } };
    });
  }
  function limparAlvoMontagem() {
    return transacionar(function () { return { hostBindings: { editingTarget: null } }; });
  }

  // O preset bruto nunca e regravado: o projeto guarda somente a entidade
  // versionada devolvida pelo calibrador Python. Desativar preserva o historico
  // em byId e tira apenas a referencia ativa das proximas decupagens.
  function perfilDecupagemAtivo() {
    var projeto = lerProjeto(), sec = projeto.decupagemProfiles || {};
    return sec.activeId && sec.byId ? (sec.byId[sec.activeId] || null) : null;
  }
  function proximaRevisaoPerfilDecupagem(perfilId) {
    var projeto = lerProjeto(), sec = projeto.decupagemProfiles || {};
    var anterior = sec.byId && sec.byId[texto(perfilId)];
    return inteiro(anterior && anterior.revisao, 0) + 1;
  }
  function validarPerfilDecupagem(perfil, projeto) {
    if (!objeto(perfil) || inteiro(perfil.schema, 0) !== 1 ||
        !texto(perfil.id) || !texto(perfil.projeto_id) ||
        inteiro(perfil.revisao, 0) < 1 || perfil.preset_base !== "bruto" ||
        !objeto(perfil.deltas) || !Object.keys(perfil.deltas).length ||
        !objeto(perfil.avaliacao)) {
      throw new Error("O perfil de decupagem voltou incompleto; nada foi salvo.");
    }
    var dono = texto(projeto && projeto.identidade && projeto.identidade.id);
    if (!dono) {
      throw new Error("Salve o projeto antes de guardar a calibração.");
    }
    if (dono !== texto(perfil.projeto_id)) {
      throw new Error("Este perfil pertence a outro projeto; nada foi salvo.");
    }
  }
  function salvarPerfilDecupagem(perfil) {
    return transacionar(function (projeto) {
      validarPerfilDecupagem(perfil, projeto);
      var sec = projeto.decupagemProfiles || colecaoUnica();
      var byId = copiar(sec.byId) || {}, id = texto(perfil.id);
      var esperada = inteiro(byId[id] && byId[id].revisao, 0) + 1;
      if (inteiro(perfil.revisao, 0) !== esperada) {
        throw new Error("A calibração mudou enquanto era salva. Compare de novo para não perder uma revisão.");
      }
      byId[id] = copiar(perfil);
      return { decupagemProfiles: { byId: byId, activeId: id } };
    });
  }
  function voltarPerfilDecupagemAoPadrao() {
    return transacionar(function (projeto) {
      var sec = projeto.decupagemProfiles || colecaoUnica();
      return { decupagemProfiles: {
        byId: copiar(sec.byId) || {}, activeId: null
      } };
    });
  }

  function tem(dados, campo) {
    return objeto(dados) && Object.prototype.hasOwnProperty.call(dados, campo);
  }
  function valorOuAnterior(dados, campo, anterior, padrao) {
    if (tem(dados, campo)) { return copiar(dados[campo]); }
    if (anterior && anterior[campo] !== undefined) { return copiar(anterior[campo]); }
    return copiar(padrao);
  }
  function salvarEntidadeDeConfig(secao, tipo, config, extras) {
    secao = copiar(secao) || colecaoUnica();
    config = objeto(config) ? copiar(config) : {};
    delete config.id; delete config.revision; delete config.provenance;
    var id = idDeterministico(tipo, config), anterior = secao.byId[id];
    var entidade = { id: id, revision: inteiro(anterior && anterior.revision, 0) || 1 };
    mesclar(entidade, config); mesclar(entidade, extras || {});
    secao.byId[id] = entidade; secao.activeId = id;
    return { secao: secao, id: id };
  }

  // O rascunho e a intenção completa da tela. Receita e fala ficam em entidades
  // próprias; o rascunho guarda somente seus IDs. Assim o plano não congela
  // cópias divergentes e todas as estações reencontram a mesma versão.
  function salvarRascunhoDiretor(dados) {
    dados = objeto(dados) ? dados : {};
    return transacionar(function (projeto) {
      var drafts = copiar(projeto.directorDrafts) || colecaoUnica();
      var id = texto(dados.id) || texto(drafts.activeId) ||
        idDeterministico("directorDraft", { scope: "active" });
      var anterior = objeto(drafts.byId[id]) ? drafts.byId[id] : null;
      var recipes = copiar(projeto.recipes) || colecaoUnica();
      var speech = copiar(projeto.speechLayers) || colecaoUnica();
      var salvo, recipeId = texto(anterior && anterior.recipeId) || texto(recipes.activeId) || null;
      var speechLayerId = texto(anterior && anterior.speechLayerId) || texto(speech.activeId) || null;
      if (tem(dados, "recipe")) {
        salvo = salvarEntidadeDeConfig(recipes, "recipe", dados.recipe,
          { provenance: "director" });
        recipes = salvo.secao; recipeId = salvo.id;
      }
      if (tem(dados, "speech")) {
        salvo = salvarEntidadeDeConfig(speech, "speechLayer", dados.speech,
          { provenance: "director" });
        speech = salvo.secao; speechLayerId = salvo.id;
      }
      var selectionId = tem(dados, "sourceSelectionId") ?
        (texto(dados.sourceSelectionId) || null) :
        (texto(anterior && anterior.sourceSelectionId) || texto(projeto.sourceSelections.activeId) || null);
      if (selectionId && !projeto.sourceSelections.byId[selectionId]) {
        throw new Error("O acervo escolhido não existe mais no projeto.");
      }
      var selectionChanged = !!(anterior && texto(anterior.sourceSelectionId) !== texto(selectionId));
      var confirmed = selectionChanged ? null : valorOuAnterior(
        dados, "confirmedInterpretation", anterior, null);
      var entidade = {
        id: id, revision: inteiro(anterior && anterior.revision, 0) + 1,
        request: texto(valorOuAnterior(dados, "request", anterior, "")),
        cutOrigin: texto(valorOuAnterior(dados, "cutOrigin", anterior, "musica")) === "markers" ?
          "markers" : "musica",
        mode: texto(valorOuAnterior(dados, "mode", anterior, "batida")) || "batida",
        source: texto(valorOuAnterior(dados, "source", anterior, "memoria")) || "memoria",
        narrative: texto(valorOuAnterior(dados, "narrative", anterior, "arco")) || "arco",
        cpm: numeroOuNulo(valorOuAnterior(dados, "cpm", anterior, 41)),
        rhythm: texto(valorOuAnterior(dados, "rhythm", anterior, "padrao")) || "padrao",
        cutPosition: texto(valorOuAnterior(dados, "cutPosition", anterior, "automatico")) || "automatico",
        sourceSelectionId: selectionId,
        confirmedInterpretation: confirmed == null ? null : copiar(confirmed),
        effects: valorOuAnterior(dados, "effects", anterior,
          { enabled: false, selected: [] }),
        recipeId: recipeId,
        speechLayerId: speechLayerId,
        // 1.5A: assinatura do estado (sequence/takes/markers/music) que gerou
        // o rascunho. Draft antigo sem o campo = null ("desconhecido") — NUNCA
        // é auto-marcado stale; a comparação com ação fica pra Fase 4.
        fingerprints: valorOuAnterior(dados, "fingerprints", anterior, null),
        provenance: "director"
      };
      drafts.byId[id] = entidade; drafts.activeId = id;
      return { recipes: recipes, speechLayers: speech, directorDrafts: drafts };
    });
  }

  // De onde vêm os cortes desta sequência: markers do editor × batida da música.
  // UMA escrita: o rascunho durável (cutOrigin) E os campos legados que
  // origemInicialDiretor (fluxo.js) lê. Antes, o card Música gravava um campo
  // que ninguém lia (gravação de 25/08: «Nos meus markers» marcado e o Diretor
  // cortando na batida). «soSeLivre»: uma grade de música nova NÃO desfaz a
  // escolha explícita de markers do editor. Devolve null quando nada muda.
  function salvarOrigemCortes(sequenceId, origem, opcoes) {
    origem = texto(origem) === "markers" ? "markers" : "musica";
    sequenceId = texto(sequenceId);
    opcoes = objeto(opcoes) ? opcoes : {};
    if (opcoes.soSeLivre && origem !== "markers" && sequenceId) {
      var atual = lerProjeto();
      var porAtual = objeto(atual.diretorCutOriginPorSequencia) ? atual.diretorCutOriginPorSequencia : {};
      if (porAtual[sequenceId] === "markers") { return null; }
    }
    return transacionar(function (projeto) {
      var porSequencia = copiar(projeto.diretorCutOriginPorSequencia);
      if (!objeto(porSequencia)) { porSequencia = {}; }
      if (sequenceId) { porSequencia[sequenceId] = origem; }
      var patch = { diretorCutOrigin: origem, diretorCutOriginPorSequencia: porSequencia };
      var drafts = copiar(projeto.directorDrafts) || colecaoUnica();
      var id = texto(drafts.activeId);
      if (id && objeto(drafts.byId[id]) && texto(drafts.byId[id].cutOrigin) !== origem) {
        var draft = copiar(drafts.byId[id]);
        draft.cutOrigin = origem;
        draft.revision = inteiro(draft.revision, 0) + 1;
        drafts.byId[id] = draft;
        patch.directorDrafts = drafts;
      }
      return patch;
    });
  }

  function criarEditPlan(dados) {
    dados = objeto(dados) ? dados : {};
    return transacionar(function (projeto) {
      var draftId = texto(dados.directorDraftId) || texto(projeto.directorDrafts.activeId);
      var draft = draftId && projeto.directorDrafts.byId[draftId];
      if (!draft) { throw new Error("Confirme o pedido do Diretor antes de planejar."); }
      var targetVersionId = texto(dados.targetVersionId);
      if (!targetVersionId) { throw new Error("O plano precisa apontar para uma versão de destino."); }
      var finalRevision = inteiro(projeto.revision, 0) + 1;
      var plans = copiar(projeto.editPlans) || colecaoUnica();
      var beatGridIds = copiar(projeto.beatGrids.activeIds) || [];
      var sourceSelectionId = texto(draft.sourceSelectionId) ||
        texto(projeto.sourceSelections.activeId) || null;
      var soundtrackId = texto(projeto.soundtracks.activeId) || null;
      var recipeId = texto(draft.recipeId) || null;
      var speechLayerId = texto(draft.speechLayerId) || null;
      var id = idDeterministico("editPlan", {
        directorDraftId: draftId, directorDraftRevision: inteiro(draft.revision, 0),
        targetVersionId: targetVersionId, projectRevision: finalRevision
      });
      var gradeRevisions = {}, i, gid, grade;
      for (i = 0; i < beatGridIds.length; i++) {
        gid = texto(beatGridIds[i]); grade = projeto.beatGrids.byId[gid];
        if (grade) { gradeRevisions[gid] = inteiro(grade.revision, 0); }
      }
      plans.byId[id] = {
        id: id, revision: 1, projectRevision: finalRevision,
        directorDraftId: draftId, directorDraftRevision: inteiro(draft.revision, 0),
        sourceSelectionId: sourceSelectionId,
        sourceSelectionRevision: sourceSelectionId && projeto.sourceSelections.byId[sourceSelectionId] ?
          inteiro(projeto.sourceSelections.byId[sourceSelectionId].revision, 0) : null,
        soundtrackId: soundtrackId,
        soundtrackRevision: soundtrackId && projeto.soundtracks.byId[soundtrackId] ?
          inteiro(projeto.soundtracks.byId[soundtrackId].revision, 0) : null,
        beatGridIds: beatGridIds, beatGridRevisions: gradeRevisions,
        recipeId: recipeId,
        recipeRevision: recipeId && projeto.recipes.byId[recipeId] ?
          inteiro(projeto.recipes.byId[recipeId].revision, 0) : null,
        speechLayerId: speechLayerId,
        speechLayerRevision: speechLayerId && projeto.speechLayers.byId[speechLayerId] ?
          inteiro(projeto.speechLayers.byId[speechLayerId].revision, 0) : null,
        targetVersionId: targetVersionId, state: "planned", provenance: "director"
      };
      plans.activeId = id;
      return { editPlans: plans };
    });
  }

  function vincularEditPlanAoHost(editPlanId, host) {
    editPlanId = texto(editPlanId); host = objeto(host) ? host : {};
    return transacionar(function (projeto) {
      var plan = projeto.editPlans.byId[editPlanId];
      var targetSequenceId = texto(host.targetSequenceId);
      if (!plan) { throw new Error("O plano de edição não existe mais."); }
      if (!targetSequenceId) { throw new Error("A sequência de destino ainda não existe."); }
      var bindings = copiar(projeto.hostBindings) || { sequences: {}, grids: {}, trackItems: {} };
      bindings.sequences[editPlanId] = {
        editPlanId: editPlanId, editPlanRevision: inteiro(plan.revision, 0),
        targetVersionId: texto(plan.targetVersionId), targetSequenceId: targetSequenceId,
        targetSequenceName: texto(host.targetSequenceName),
        state: texto(host.state) || "realized"
      };
      return { hostBindings: bindings };
    });
  }

  function contextoEditPlanAtivo() {
    var projeto = lerProjeto(), id = texto(projeto.editPlans.activeId);
    var plan = id && projeto.editPlans.byId[id];
    if (!plan) { return null; }
    var binding = projeto.hostBindings.sequences[id] || {};
    var targetSequenceId = texto(binding.targetSequenceId);
    return congelar({
      editPlanId: id, projectRevision: inteiro(plan.projectRevision, 0),
      targetVersionId: texto(plan.targetVersionId), targetSequenceId: targetSequenceId,
      idempotencyKey: "director:" + id + ":" + inteiro(plan.projectRevision, 0) +
        ":" + texto(plan.targetVersionId)
    });
  }

  function caminhoCanonico(v) { return texto(v).replace(/\\/g, "/"); }
  function mesmoNumero(a, b) {
    var na = numeroOuNulo(a), nb = numeroOuNulo(b);
    return na === nb;
  }
  function nomeArquivo(v) {
    var partes = caminhoCanonico(v).split("/");
    return partes[partes.length - 1] || "";
  }
  function duracaoLeiga(seg) {
    seg = Math.max(0, Math.round(Number(seg) || 0));
    if (!seg) { return ""; }
    if (seg % 60 === 0) { return (seg / 60) + " min"; }
    return seg + " s";
  }
  function respostasAbsorvidas(briefing) {
    briefing = objeto(briefing) ? briefing : {};
    var consumidas = copiar(objeto(briefing.consumidas) ? briefing.consumidas : {}) || {};
    var k, v;
    for (k in briefing) {
      if (!briefing.hasOwnProperty(k) || k === "consumidas") { continue; }
      v = briefing[k];
      if (v !== null && v !== undefined && v !== "" &&
          (!lista(v) || v.length) && (!objeto(v) || Object.keys(v).length)) {
        consumidas[k] = true;
      }
    }
    return consumidas;
  }
  function pedidoDosFatos(projeto, fatos) {
    fatos = objeto(fatos) ? fatos : {};
    var b = objeto(projeto.briefing) ? projeto.briefing : {};
    var partes = [], trilha = null, sel = null, refs = [], dur = 0, bpm = Number(fatos.bpm) || 0;
    var trilhaId = texto(fatos.soundtrackId) || texto(projeto.soundtracks.activeId);
    if (trilhaId && projeto.soundtracks.byId[trilhaId]) { trilha = projeto.soundtracks.byId[trilhaId]; }
    if (b.tipoEvento) { partes.push("evento: " + texto(b.tipoEvento)); }
    if (trilha) {
      if (trilha.sourcePath) { partes.push("música: " + nomeArquivo(trilha.sourcePath)); }
      dur = Number(trilha.sourceOut) - Number(trilha.sourceIn);
      if (dur > 0) { partes.push("duração: " + duracaoLeiga(dur)); }
      if (!bpm && trilha.analise) { bpm = Number(trilha.analise.bpm) || 0; }
    }
    if (bpm > 0) { partes.push(Math.round(bpm) + " BPM"); }
    if (projeto.setup && projeto.setup.orientacao) {
      partes.push("formato: " + texto(projeto.setup.orientacao));
    }
    if (projeto.sourceSelections.activeId) {
      sel = projeto.sourceSelections.byId[projeto.sourceSelections.activeId];
      refs = sel && lista(sel.sourceRefs) ? sel.sourceRefs : [];
      if (refs.length) { partes.push(refs.length + (refs.length === 1 ? " acervo" : " acervos")); }
    }
    if (b.receita) { partes.push("estilo: " + texto(b.receita)); }
    return partes.length ? "Criar edição com " + partes.join("; ") + "." : "";
  }
  function patchAbsorcao(projeto, fatos) {
    var b = objeto(projeto.briefing) ? projeto.briefing : {};
    var drafts = copiar(projeto.directorDrafts) || colecaoUnica();
    var id = texto(drafts.activeId), anterior = id && drafts.byId[id];
    var pedido = pedidoDosFatos(projeto, fatos);
    if (!id) {
      id = idDeterministico("directorDraft", { initial: true,
        recipeId: texto(projeto.recipes.activeId) || null });
      anterior = null;
    }
    var podeAtualizar = !anterior || !texto(anterior.request) ||
      (anterior.provenance === "briefingImporter" && anterior.editable !== false);
    if (pedido && podeAtualizar && (!anterior || texto(anterior.request) !== pedido)) {
      drafts.byId[id] = {
        id: id,
        revision: inteiro(anterior && anterior.revision, 0) + 1,
        recipeId: texto(anterior && anterior.recipeId) || texto(projeto.recipes.activeId) || null,
        request: pedido,
        editable: true,
        provenance: "briefingImporter"
      };
      drafts.activeId = id;
    }
    return {
      briefing: { consumidas: respostasAbsorvidas(b) },
      directorDrafts: drafts
    };
  }

  // Trilhas ativas do projeto, na ordem da fila (activeIds). Projeto antigo só
  // tem activeId — vale como fila de uma música só, sem reescrever nada.
  function soundtracksAtivas(projeto) {
    var sec = objeto(projeto) && objeto(projeto.soundtracks) ? projeto.soundtracks : {};
    var ids = lista(sec.activeIds) ? sec.activeIds : (sec.activeId ? [sec.activeId] : []);
    var out = [], i;
    for (i = 0; i < ids.length; i++) {
      if (sec.byId && sec.byId[ids[i]]) { out.push(sec.byId[ids[i]]); }
    }
    return out;
  }

  // A Grade é a dona da escolha musical. A identidade nasce do arquivo e a
  // janela é metadado: mudar o recorte nunca altera a mídia no disco.
  function salvarTrilha(dados) {
    dados = objeto(dados) ? dados : {};
    var sourcePath = caminhoCanonico(dados.sourcePath);
    if (!sourcePath) { throw new Error("Escolha uma música antes de salvar a trilha."); }
    return transacionar(function (projeto) {
      var sec = copiar(projeto.soundtracks) || colecaoUnica();
      var id = texto(dados.id) || idDeterministico("soundtrack", {
        sourcePath: sourcePath.toLowerCase()
      });
      var anterior = objeto(sec.byId[id]) ? sec.byId[id] : null;
      var sourceIn = Math.max(0, Number(dados.sourceIn) || 0);
      var sourceOut = numeroOuNulo(dados.sourceOut);
      if (sourceOut != null && !(sourceOut > sourceIn)) { sourceOut = null; }
      var eraCanonica = !!(anterior && anterior.provenance &&
        String(anterior.provenance).indexOf("legacy") !== 0);
      var mudouJanela = !!(eraCanonica &&
        (!mesmoNumero(anterior.sourceIn, sourceIn) || !mesmoNumero(anterior.sourceOut, sourceOut)));
      var entidade = {
        id: id,
        revision: anterior ? (eraCanonica ? inteiro(anterior.revision, 0) + 1 : 1) : 1,
        sourcePath: sourcePath,
        sourceIn: sourceIn,
        sourceOut: sourceOut,
        analise: mudouJanela ? null : (dados.analise == null ?
          (anterior ? copiar(anterior.analise) : null) : copiar(dados.analise)),
        provenance: texto(dados.origem) || "grade"
      };
      sec.byId[id] = entidade;
      // Multigrade: a timeline pode ter DUAS músicas montadas. A trilha salva
      // agora entra numa fila (activeIds, mais recente na frente) e activeId
      // continua sendo o espelho da primeira — os leitores antigos seguem vivos.
      if (!lista(sec.activeIds)) { sec.activeIds = sec.activeId ? [sec.activeId] : []; }
      var pos = -1, iAtiva;
      for (iAtiva = 0; iAtiva < sec.activeIds.length; iAtiva++) {
        if (texto(sec.activeIds[iAtiva]) === id) { pos = iAtiva; break; }
      }
      if (pos >= 0) { sec.activeIds.splice(pos, 1); }
      sec.activeIds.unshift(id);
      sec.activeId = sec.activeIds[0];
      var patch = {
        soundtracks: sec,
        briefing: { musica: { path: sourcePath, sourceIn: sourceIn,
          sourceOut: sourceOut, origem: entidade.provenance } }
      };
      if (dados.legacyDraft) { patch.gradeAssistente = copiar(dados.legacyDraft); }
      if (mudouJanela) {
        var grids = copiar(projeto.beatGrids) || colecaoMultipla(), gid;
        for (gid in grids.byId) {
          if (grids.byId.hasOwnProperty(gid) && grids.byId[gid].soundtrackId === id) {
            grids.byId[gid].state = "needs_analysis";
          }
        }
        patch.beatGrids = grids;
      }
      var base = copiar(projeto); base.soundtracks = sec;
      base.briefing = copiar(objeto(projeto.briefing) ? projeto.briefing : {});
      base.briefing.musica = copiar(patch.briefing.musica);
      mesclar(patch, patchAbsorcao(base, { soundtrackId: id,
        bpm: entidade.analise && entidade.analise.bpm }));
      return patch;
    });
  }

  function salvarGrade(dados) {
    dados = objeto(dados) ? dados : {};
    return transacionar(function (projeto) {
      // Grade por BATIDA: a música salva é obrigatória — é dela que a batida sai.
      // Grade de MARKERS (2026-08-01): o editor corta na mão sobre uma trilha que
      // pode ter DUAS músicas montadas na timeline; não existe "a música do
      // projeto" pra apontar. Essa grade ancora na SEQUÊNCIA da edição.
      var ehMarkers = texto(dados.provenance) === "markers";
      var sequenceId = texto(dados.sequenceId);
      var soundtrackId = texto(dados.soundtrackId) || texto(projeto.soundtracks.activeId);
      if (!soundtrackId || !projeto.soundtracks.byId[soundtrackId]) { soundtrackId = ""; }
      if (!sequenceId) {
        throw new Error("A grade precisa da sequência ativa para ser salva.");
      }
      if (!ehMarkers && !soundtrackId) {
        throw new Error("A grade precisa apontar para a música salva no projeto.");
      }
      var sec = copiar(projeto.beatGrids) || colecaoMultipla();
      // F9A: até a grade musical pertence à sequência. A mesma trilha em duas
      // timelines gera duas entidades e nunca reaproveita a realização da outra.
      var id = idDeterministico("beatGrid", {
        legacyLayerId: texto(dados.legacyLayerId) || "active",
        sequenceId: sequenceId, soundtrackId: soundtrackId || null
      });
      var anterior = objeto(sec.byId[id]) ? sec.byId[id] : null, ativos = [id], i;
      // Grade de MARKERS (procedência "markers"): a verdade é a lista literal de
      // tempos de corte que o editor marcou na timeline — não existe BPM. Por
      // isso bpm null tem que CHEGAR null (numeroOuNulo(null) vira 0, e um
      // beatGrid de 0 BPM é uma meia-verdade que o pedido do Diretor repete).
      var tempos = [], iT, tT;
      if (lista(dados.cutTimes)) {
        for (iT = 0; iT < dados.cutTimes.length; iT++) {
          tT = numeroOuNulo(dados.cutTimes[iT]);
          if (tT != null && tT >= 0) { tempos.push(tT); }
        }
      }
      sec.byId[id] = {
        id: id, revision: inteiro(anterior && anterior.revision, 0) + 1,
        soundtrackId: soundtrackId || null,
        sequenceId: sequenceId,
        sequenceName: texto(dados.sequenceName),
        legacyLayerId: texto(dados.legacyLayerId),
        bpm: dados.bpm == null ? null : numeroOuNulo(dados.bpm),
        firstBeat: numeroOuNulo(dados.firstBeat),
        dropTimes: copiar(lista(dados.dropTimes) ? dados.dropTimes : []),
        cutTimes: tempos,
        step: Number(dados.step) > 0 ? Number(dados.step) : 1,
        durationMode: texto(dados.durationMode) || "musica",
        durationValue: Number(dados.durationValue) || 0,
        state: "saved",
        provenance: texto(dados.provenance) === "markers" ? "markers" : "grade"
      };
      for (i = 0; i < sec.activeIds.length; i++) {
        if (sec.activeIds[i] !== id) { ativos.push(sec.activeIds[i]); }
      }
      sec.activeIds = ativos;
      var base = copiar(projeto); base.beatGrids = sec;
      var patch = { beatGrids: sec };
      mesclar(patch, patchAbsorcao(base, { bpm: dados.bpm, soundtrackId: soundtrackId }));
      return patch;
    });
  }

  function absorverBriefing(fatosConhecidos) {
    return transacionar(function (projeto) {
      return patchAbsorcao(projeto, fatosConhecidos || {});
    });
  }

  function gradePorLegado(projeto, legacyLayerId, sequenceId) {
    var ids = projeto.beatGrids.activeIds || [], i, g;
    for (i = 0; i < ids.length; i++) {
      g = projeto.beatGrids.byId[ids[i]];
      if (g && texto(g.legacyLayerId) === texto(legacyLayerId) &&
          texto(g.sequenceId) === texto(sequenceId)) { return g; }
    }
    return null;
  }
  function reconciliarGradeHost(host) {
    host = objeto(host) ? host : {};
    var atual = lerProjeto(), grade = gradePorLegado(atual, host.legacyLayerId, host.sequenceId);
    var markers = objeto(host.markers) ? host.markers : {}, item = objeto(host.trackItem) ? host.trackItem : {};
    if (!grade || !texto(host.sequenceId)) { return atual; }
    var estado = texto(host.state);
    if (estado !== "needs_replant" && estado !== "music_missing") {
      estado = Number(markers.count) > 0 ? "realized" : "needs_replant";
    }
    var gridBinding = {
      state: estado, sequenceId: texto(host.sequenceId),
      beatGridRevision: inteiro(grade.revision, 0),
      sequenceName: texto(host.sequenceName), markerName: texto(markers.name),
      markerCount: inteiro(markers.count, 0), markerStart: numeroOuNulo(markers.start),
      markerEnd: numeroOuNulo(markers.end)
    };
    var trackBinding = grade.soundtrackId ? {
      state: estado === "realized" ? "unconfirmed" : estado,
      sequenceId: texto(host.sequenceId), trackItemId: null, mediaNodeId: null,
      trackIndex: null, startSeq: null, endSeq: null, sourceIn: null,
      sourceOut: null, sourcePath: ""
    } : null;
    if (texto(item.trackItemId) && grade.soundtrackId) {
      trackBinding = {
        state: "realized", sequenceId: texto(host.sequenceId),
        trackItemId: texto(item.trackItemId), mediaNodeId: texto(item.mediaNodeId),
        trackIndex: inteiro(item.trackIndex, 0), startSeq: numeroOuNulo(item.startSeq),
        endSeq: numeroOuNulo(item.endSeq), sourceIn: numeroOuNulo(item.sourceIn),
        sourceOut: numeroOuNulo(item.sourceOut), sourcePath: caminhoCanonico(item.sourcePath)
      };
    }
    if (JSON.stringify(ordenar(atual.hostBindings.grids[grade.id] || null)) ===
        JSON.stringify(ordenar(gridBinding)) &&
        JSON.stringify(ordenar(atual.hostBindings.trackItems[grade.soundtrackId] || null)) ===
        JSON.stringify(ordenar(trackBinding))) { return atual; }
    return transacionar(function (projeto) {
      var bindings = copiar(projeto.hostBindings) || { sequences: {}, grids: {}, trackItems: {} };
      bindings.grids[grade.id] = gridBinding;
      bindings.sequences[texto(host.sequenceId)] = {
        sequenceId: texto(host.sequenceId), name: texto(host.sequenceName), state: "realized"
      };
      if (trackBinding) { bindings.trackItems[grade.soundtrackId] = trackBinding; }
      return { hostBindings: bindings };
    });
  }

  function resultadoCapacidade(nome, ok, faltando, acaoInline) {
    return {
      capacidade: nome, ok: ok === true,
      faltando: ok === true ? [] : (faltando || []),
      acaoInline: ok === true ? null : (acaoInline || null)
    };
  }
  function acao(rotulo, destino) { return { rotulo: rotulo, destino: destino }; }
  function ativo(sec) {
    return !!(sec && sec.activeId && sec.byId && sec.byId[sec.activeId]);
  }
  function gradesAtivas(projeto, somenteSalvas) {
    var sec = projeto.beatGrids, out = [], ids = sec.activeIds || [], i, g;
    for (i = 0; i < ids.length; i++) {
      g = sec.byId[ids[i]];
      if (g && (!somenteSalvas || g.state === "saved")) { out.push(g); }
    }
    return out;
  }
  function resolverCapacidade(nome, contextoHost) {
    var projeto = lerProjeto(), ctx = contextoHost || {}, ok = false, grades, i, bind;
    if (nome === "project.saved") {
      ok = !!(ctx.projectId || (projeto.identidade && projeto.identidade.id));
      return resultadoCapacidade(nome, ok, ["projeto salvo"], acao("Salvar projeto", "comecar"));
    }
    if (nome === "material.source") {
      ok = !!(projeto.setup && projeto.setup.origem);
      return resultadoCapacidade(nome, ok, ["material de origem"], acao("Escolher material", "comecar"));
    }
    if (nome === "sourceSelection.available") {
      ok = ativo(projeto.sourceSelections);
      return resultadoCapacidade(nome, ok, ["fontes para a edição"], acao("Escolher acervos", "takes"));
    }
    if (nome === "soundtrack.selected") {
      ok = ativo(projeto.soundtracks);
      return resultadoCapacidade(nome, ok, ["música escolhida"], acao("Escolher música", "grade"));
    }
    if (nome === "beatGrid.saved") {
      ok = gradesAtivas(projeto, true).length > 0;
      return resultadoCapacidade(nome, ok, ["grade salva"], acao("Criar grade", "grade"));
    }
    if (nome === "beatGrid.realized") {
      grades = gradesAtivas(projeto, true);
      for (i = 0; i < grades.length; i++) {
        bind = projeto.hostBindings.grids[grades[i].id];
        if (bind && bind.state === "realized" && texto(bind.sequenceId) === texto(ctx.sequenceId)) {
          if (grades[i].provenance === "grade" &&
              Number(bind.beatGridRevision) !== Number(grades[i].revision)) { continue; }
          ok = true; break;
        }
      }
      return resultadoCapacidade(nome, ok, ["grade nesta timeline"],
        acao("Restaurar grade nesta timeline", "grade"));
    }
    if (nome === "director.request") {
      ok = ativo(projeto.directorDrafts) && !!texto(
        projeto.directorDrafts.byId[projeto.directorDrafts.activeId].request);
      return resultadoCapacidade(nome, ok, ["pedido do Diretor"], acao("Escrever pedido", "montar"));
    }
    if (nome === "speechLayer.ready") {
      var falaAtiva = ativo(projeto.speechLayers) ?
        projeto.speechLayers.byId[projeto.speechLayers.activeId] : null;
      ok = !!falaAtiva && (texto(falaAtiva.mode) !== "existingTimeline" ||
        (texto(falaAtiva.status) === "ready" && objeto(falaAtiva.transcript)));
      return resultadoCapacidade(nome, ok, ["fala pronta"], acao("Usar fala selecionada", "montar"));
    }
    if (nome === "editPlan.ready") {
      ok = ativo(projeto.editPlans);
      return resultadoCapacidade(nome, ok, ["plano de edição"], acao("Conferir montagem", "montar"));
    }
    if (nome === "version.target") {
      ok = !!texto(ctx.targetSequenceId || ctx.sequenceId);
      return resultadoCapacidade(nome, ok, ["versão de destino"], acao("Escolher versão", "montar"));
    }
    return resultadoCapacidade(nome, false, ["capacidade desconhecida"], null);
  }

  VIBE.projectStore = {
    schemaVersion: SCHEMA_VERSION,
    lerProjeto: lerProjeto,
    migrarLegado: migrarLegado,
    transacionar: transacionar,
    salvarSelecaoFontes: salvarSelecaoFontes,
    alvoMontagemAtual: alvoMontagemAtual,
    salvarAlvoMontagem: salvarAlvoMontagem,
    limparAlvoMontagem: limparAlvoMontagem,
    perfilDecupagemAtivo: perfilDecupagemAtivo,
    proximaRevisaoPerfilDecupagem: proximaRevisaoPerfilDecupagem,
    salvarPerfilDecupagem: salvarPerfilDecupagem,
    voltarPerfilDecupagemAoPadrao: voltarPerfilDecupagemAoPadrao,
    salvarRascunhoDiretor: salvarRascunhoDiretor,
    salvarOrigemCortes: salvarOrigemCortes,
    criarEditPlan: criarEditPlan,
    vincularEditPlanAoHost: vincularEditPlanAoHost,
    contextoEditPlanAtivo: contextoEditPlanAtivo,
    salvarTrilha: salvarTrilha,
    soundtracksAtivas: soundtracksAtivas,
    salvarGrade: salvarGrade,
    absorverBriefing: absorverBriefing,
    reconciliarGradeHost: reconciliarGradeHost,
    resolverCapacidade: resolverCapacidade,
    idDeterministico: idDeterministico
  };
})();
