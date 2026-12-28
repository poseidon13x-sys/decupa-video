/* DECUPA.VIDEO v4 — sequence-context.js
   Uma ação recebe uma única fotografia {projectId, sequenceID}. Se a timeline
   visível divergir do vínculo salvo, o editor escolhe antes de qualquer mutação.
   Troca de projeto suspende os cliques e apaga derivados até a memória nova estar
   pronta. Nenhuma função daqui cria ou ativa sequência por conta própria. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var _ultima = null, _acao = null, _ouvintes = [];
  var _suspenso = false, _projetoPendente = "";
  var _fotografiaGeracao = 0, _prontidaoEpoch = 0, _lifecycleEpoch = 0;
  var _identidade = { known: false, id: "", epoch: 0 };
  var _tokenSeq = 0, _tokensAtivos = {}, _ordemTokens = [], MAX_TOKENS = 32;

  function texto(v) { return v == null ? "" : String(v); }
  function copia(ctx) {
    if (!ctx) { return null; }
    return {
      projectId: ctx.projectId,
      sequenceID: ctx.sequenceID,
      nome: ctx.nome,
      w: ctx.w,
      h: ctx.h,
      fps: ctx.fps,
      playhead_s: ctx.playhead_s,
      acao: ctx.acao,
      fotografadoEm: ctx.fotografadoEm
    };
  }
  function copiarObjeto(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function projetoAtualId() {
    try {
      var p = VIBE.ponte && VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : null;
      return texto(p && p.id);
    } catch (e) { return ""; }
  }
  function mudarIdentidade(known, projectId) {
    var id = known ? texto(projectId) : "";
    known = !!known && !!id;
    if (_identidade.known === known && _identidade.id === id) { return false; }
    _identidade = { known: known, id: id, epoch: _identidade.epoch + 1 };
    return true;
  }
  function registrarProjetoCanonico(projectId) {
    var id = texto(projectId);
    return id ? mudarIdentidade(true, id) : false;
  }
  function registrarProjetoDesconhecido() {
    return mudarIdentidade(false, "");
  }
  function erroProjetoMudou() {
    return new Error("O projeto mudou durante a ação. Nada foi alterado. Revise a timeline antes de tentar de novo.");
  }
  function erroProjetoDesconhecido() {
    return new Error("Não consegui confirmar qual projeto está aberto. Nada foi alterado. Aguarde o Premiere e tente de novo.");
  }
  function contarTokensAtivos() {
    var n = 0, k;
    for (k in _tokensAtivos) {
      if (Object.prototype.hasOwnProperty.call(_tokensAtivos, k)) { n++; }
    }
    return n;
  }
  function limparOrdemTokens() {
    var nova = [], i, id;
    for (i = 0; i < _ordemTokens.length; i++) {
      id = _ordemTokens[i];
      if (_tokensAtivos[id]) { nova.push(id); }
    }
    _ordemTokens = nova;
  }
  function iniciarTokenAcao(acao) {
    if (_suspenso) { throw erroCarregando(); }
    var observado = projetoAtualId();
    if (observado) { registrarProjetoCanonico(observado); }
    else if (_identidade.known) { registrarProjetoDesconhecido(); }
    limparOrdemTokens();
    if (_ordemTokens.length >= MAX_TOKENS) {
      throw new Error("Já existe outra ação em andamento. Aguarde ela terminar e tente de novo.");
    }
    var token = {
      id: String(++_tokenSeq), acao: texto(acao || "ação"),
      identityKnown: _identidade.known, projectId: _identidade.id,
      identityEpoch: _identidade.epoch, lifecycleEpoch: _lifecycleEpoch,
      fechado: false
    };
    _tokensAtivos[token.id] = token; _ordemTokens.push(token.id);
    return token;
  }
  function encerrarToken(token) {
    if (!token || token.fechado) { return; }
    token.fechado = true; delete _tokensAtivos[token.id]; limparOrdemTokens();
  }
  function validarToken(token) {
    if (!token || token.fechado || !_tokensAtivos[token.id]) { throw erroProjetoMudou(); }
    var observado = projetoAtualId();
    if (token.identityKnown) {
      if (observado) { registrarProjetoCanonico(observado); }
      else { registrarProjetoDesconhecido(); }
      if (!_identidade.known || _identidade.epoch !== token.identityEpoch ||
          _identidade.id !== token.projectId || observado !== token.projectId) {
        throw erroProjetoMudou();
      }
      return observado;
    }
    // A ação nasceu antes de o host expor a identidade. Uma primeira leitura
    // estável pode semear o ID, mas qualquer evento de lifecycle no intervalo
    // torna essa semente ambígua e fecha a ação sem retry.
    if (_lifecycleEpoch !== token.lifecycleEpoch) { throw erroProjetoMudou(); }
    if (!observado) { throw erroProjetoDesconhecido(); }
    if (_identidade.known && _identidade.id !== observado) { throw erroProjetoMudou(); }
    if (!_identidade.known) { registrarProjetoCanonico(observado); }
    token.identityKnown = true; token.projectId = observado;
    token.identityEpoch = _identidade.epoch;
    return observado;
  }
  function emitir(tipo, dados) {
    var evento = dados || {};
    evento.tipo = tipo;
    var lista = _ouvintes.slice();
    for (var i = 0; i < lista.length; i++) {
      try { lista[i](evento); } catch (e) {}
    }
  }

  function sequenceIdDaCamada(cam) {
    return texto((cam && (cam.sequenceId || cam.sequenceID)) ||
      (cam && cam.realizacao && cam.realizacao.sequenceId) ||
      (cam && cam.clipeMusicaSequenceId) ||
      (cam && cam.musica && cam.musica.sequenceId));
  }
  function camadasDaSequencia(camadas, sequenceId) {
    var alvo = texto(sequenceId), out = [], lista = camadas || [];
    if (!alvo) { return out; }
    for (var i = 0; i < lista.length; i++) {
      if (sequenceIdDaCamada(lista[i]) === alvo) { out.push(lista[i]); }
    }
    return out;
  }
  function gradeCanonicaDaSequencia(mem, sequenceId) {
    var grids = mem && mem.beatGrids, ids = (grids && grids.activeIds) || [];
    var bindings = (mem && mem.hostBindings && mem.hostBindings.grids) || {};
    var alvo = texto(sequenceId), i, g, bind;
    for (i = 0; i < ids.length; i++) {
      g = grids && grids.byId && grids.byId[ids[i]];
      bind = g && bindings[g.id];
      if (!g || g.state !== "saved") { continue; }
      if (texto(g.sequenceId) === alvo ||
          (bind && bind.state === "realized" && texto(bind.sequenceId) === alvo)) {
        return g;
      }
    }
    return null;
  }
  function gradeDaSequencia(mem, ctx) {
    mem = mem || {}; ctx = ctx || {};
    var projectId = texto(ctx.projectId), sequenceId = texto(ctx.sequenceID || ctx.sequenceId);
    var dono = texto(mem.identidade && mem.identidade.id);
    if (!sequenceId || (projectId && dono && projectId !== dono)) {
      return { projectId: projectId, sequenceId: sequenceId, bpm: null, camada: null };
    }
    var canonica = gradeCanonicaDaSequencia(mem, sequenceId);
    if (canonica) {
      return { projectId: projectId, sequenceId: sequenceId,
        bpm: Number(canonica.bpm) > 0 ? Number(canonica.bpm) : null,
        camada: copiarObjeto(canonica) };
    }
    var cams = camadasDaSequencia(mem.camadas || [], sequenceId), cam = null;
    for (var i = 0; i < cams.length; i++) {
      if (Number(cams[i].bpm) > 0) { cam = cams[i]; break; }
    }
    return { projectId: projectId, sequenceId: sequenceId,
      bpm: cam ? Number(cam.bpm) : null, camada: cam ? copiarObjeto(cam) : null };
  }
  function chaveGradeOrfa(cam, grid) {
    var legado = texto((cam && cam.id) || (grid && grid.legacyLayerId));
    if (legado) { return "camada:" + legado; }
    if (grid && grid.id) { return "grade:" + texto(grid.id); }
    return "grade:" + texto((cam && cam.bpm) || (grid && grid.bpm)) + ":" +
      texto((cam && cam.primeiraBatida) || (grid && grid.firstBeat));
  }
  function gradeOrfaPendente(mem) {
    mem = mem || {};
    var decisoes = mem.gradeOrfaDecisoes || {}, cams = mem.camadas || [];
    var grids = mem.beatGrids || {}, mapa = grids.byId || {}, ids = grids.activeIds || [];
    var i, j, cam, grid, chave;
    for (i = 0; i < cams.length; i++) {
      cam = cams[i] || {};
      if (sequenceIdDaCamada(cam) || !(Number(cam.bpm) > 0)) { continue; }
      grid = null;
      for (j = 0; j < ids.length; j++) {
        if (mapa[ids[j]] && texto(mapa[ids[j]].legacyLayerId) === texto(cam.id)) {
          grid = mapa[ids[j]]; break;
        }
      }
      chave = chaveGradeOrfa(cam, grid);
      if (!decisoes[chave]) {
        return { chave: chave, bpm: Number(cam.bpm), legacyLayerId: texto(cam.id),
          beatGridId: texto(grid && grid.id) };
      }
    }
    for (i = 0; i < ids.length; i++) {
      grid = mapa[ids[i]] || {};
      if (texto(grid.sequenceId) || grid.state !== "saved" || !(Number(grid.bpm) > 0)) { continue; }
      var bind = ((mem.hostBindings || {}).grids || {})[grid.id];
      if (bind && bind.state === "realized" && texto(bind.sequenceId)) { continue; }
      chave = chaveGradeOrfa(null, grid);
      if (!decisoes[chave]) {
        return { chave: chave, bpm: Number(grid.bpm),
          legacyLayerId: texto(grid.legacyLayerId), beatGridId: texto(grid.id) };
      }
    }
    return null;
  }
  function mensagemGradeOrfa(orfa) {
    var bpm = Number(orfa && orfa.bpm);
    return "Achei uma grade de " + (isFinite(bpm) ? bpm : "?") +
      " BPM salva antes desta versão, sem dono. Ela é desta timeline?";
  }
  function decidirGradeOrfa(orfa, ctx, decisao) {
    if (!orfa || !ctx || !texto(ctx.sequenceID)) { return null; }
    if (decisao !== "adotar" && decisao !== "descartar") { return null; }
    var mem = VIBE.ponte.lerMemoria() || {}, patch = {};
    var decisoes = copiarObjeto(mem.gradeOrfaDecisoes || {});
    decisoes[orfa.chave] = { decisao: decisao,
      sequenceId: decisao === "adotar" ? texto(ctx.sequenceID) : "",
      decididoEm: (new Date()).toISOString() };
    patch.gradeOrfaDecisoes = decisoes;
    if (decisao === "adotar") {
      var cams = copiarObjeto(mem.camadas || []), i;
      for (i = 0; i < cams.length; i++) {
        if (texto(cams[i] && cams[i].id) === texto(orfa.legacyLayerId)) {
          cams[i].sequenceId = texto(ctx.sequenceID);
        }
      }
      patch.camadas = cams;
      var grids = copiarObjeto(mem.beatGrids || null);
      if (grids && grids.byId && orfa.beatGridId && grids.byId[orfa.beatGridId]) {
        grids.byId[orfa.beatGridId].sequenceId = texto(ctx.sequenceID);
        patch.beatGrids = grids;
      }
    }
    var salvo = VIBE.ponte.salvarMemoria(patch) || mem;
    atualizarDerivados(ctx);
    return salvo;
  }
  function atualizarDerivados(ctx) {
    var grade = { projectId: texto(ctx && ctx.projectId),
      sequenceId: texto(ctx && ctx.sequenceID), bpm: null };
    if (ctx && VIBE.ponte && VIBE.ponte.lerMemoria) {
      try { grade = gradeDaSequencia(VIBE.ponte.lerMemoria() || {}, ctx); } catch (e) {}
    }
    try {
      if (VIBE.estado && VIBE.estado.patch) {
        VIBE.estado.patch({ contexto: { projectId: grade.projectId,
          sequenceId: grade.sequenceId }, grade: grade });
      }
    } catch (e2) {}
    return grade;
  }

  function lerDump(raw, projectId) {
    var dados = VIBE.ponte.jsonDe(raw) || {};
    var seq = dados.seq || {};
    var id = texto(seq.sequenceID || seq.id);
    if (!id) { throw new Error("Abra uma sequência no Premiere e tente de novo."); }
    return {
      projectId: texto(projectId),
      sequenceID: id,
      nome: texto(seq.nome || seq.name || "Sequência sem nome"),
      w: Number(seq.w || seq.width || 0),
      h: Number(seq.h || seq.height || 0),
      fps: Number(seq.fps || 0),
      playhead_s: Math.max(0, Number(seq.playhead_s || 0))
    };
  }
  function publicar(ctx) {
    _ultima = copia(ctx);
    atualizarDerivados(ctx);
    emitir("contexto", { contexto: copia(ctx) });
    return copia(ctx);
  }
  function erroCarregando() {
    return new Error("Estou carregando o projeto novo. Aguarde um instante e tente de novo.");
  }
  function erroFotografiaDesatualizada() {
    var erro = new Error("A leitura da sequência ficou desatualizada. Tente de novo.");
    // Marca de estado TRANSITÓRIO: existe uma leitura mais nova, então esta
    // resposta não é uma verdade sobre o Premiere — é só uma corrida perdida.
    // Vitrine que perde a corrida apenas não pinta; AÇÃO que perde tem de ler
    // de novo (ver fotografarParaAcao) em vez de acusar o editor.
    erro.leituraSuperada = true;
    return erro;
  }
  function fotografar(acao, prioridadeAcao, token) {
    if (_suspenso) { return Promise.reject(erroCarregando()); }
    if (!VIBE.ponte || !VIBE.ponte.evalJsx || !VIBE.ponte.jsonDe) {
      return Promise.reject(new Error("Não consegui consultar a sequência ativa."));
    }
    var projetoAntes = projetoAtualId(), geracao, prontidaoAntes = _prontidaoEpoch;
    if (prioridadeAcao) {
      if (!token) { return Promise.reject(erroProjetoMudou()); }
      // Uma ação invalida vitrines antigas, mas ações concorrentes mantêm
      // tokens próprios: a resposta crua de uma nunca é consumida pela outra.
      _fotografiaGeracao++;
    } else {
      if (projetoAntes) { registrarProjetoCanonico(projetoAntes); }
      geracao = ++_fotografiaGeracao;
    }
    return Promise.resolve(VIBE.ponte.evalJsx("editarDumpTimeline", []))
      .then(function (raw) {
        var projetoDepois = projetoAtualId();
        if (prioridadeAcao) {
          projetoDepois = validarToken(token);
          if (prontidaoAntes !== _prontidaoEpoch) { throw erroFotografiaDesatualizada(); }
        } else {
          if (geracao !== _fotografiaGeracao) { throw erroFotografiaDesatualizada(); }
          if (projetoAntes && projetoDepois !== projetoAntes) {
            if (projetoDepois) { registrarProjetoCanonico(projetoDepois); }
            else { registrarProjetoDesconhecido(); }
            throw new Error("O projeto mudou durante a leitura. Aguarde a tela nova e tente de novo.");
          }
          if (!projetoAntes && projetoDepois) { registrarProjetoCanonico(projetoDepois); }
        }
        var ctx = lerDump(raw, projetoDepois || projetoAntes);
        ctx.acao = texto(acao || "ação");
        ctx.fotografadoEm = (new Date()).toISOString();
        return publicar(ctx);
      });
  }

  // Readiness/foco do MESMO projeto pode invalidar a fotografia e ganhar uma
  // refotografia controlada. Identidade diferente nunca cai nesse retry: o
  // epoch do token recusa A→B, A→B→A, A→unknown e unknown com lifecycle.
  function fotografarParaAcao(acao, tentativas, token) {
    return fotografar(acao, true, token).then(null, function (erro) {
      if (!(erro && erro.leituraSuperada === true) || !(tentativas > 0)) { throw erro; }
      return fotografarParaAcao(acao, tentativas - 1, token);
    });
  }

  function fecharModal(ov, valor, resolver) {
    try { if (ov && ov.parentNode) { ov.parentNode.removeChild(ov); } } catch (e) {}
    resolver(valor);
  }
  function confirmarNaTela(ctx, salvo) {
    return new Promise(function (resolver) {
      if (typeof document === "undefined" || !document.body || !document.createElement) {
        resolver("cancelar"); return;
      }
      var ov = document.createElement("div"), box = document.createElement("div");
      ov.className = "sc-veu"; box.className = "sc-modal";
      ov.setAttribute("style", "position:fixed;inset:0;z-index:10020;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:18px");
      box.setAttribute("style", "max-width:360px;width:100%;background:#1b1b1f;border:1px solid #45454d;border-radius:12px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.55)");
      var tit = document.createElement("b"), msg = document.createElement("p"), row = document.createElement("div");
      tit.textContent = "Qual sequência devo usar?";
      msg.textContent = "Você está em " + ctx.nome + ", mas o plugin estava trabalhando em " +
        texto(salvo.sequenceName || "outra sequência") + ". Trabalhar nesta ou voltar para aquela?";
      row.setAttribute("style", "display:flex;flex-direction:column;gap:8px");
      function botao(rotulo, valor, principal) {
        var b = document.createElement("button"); b.type = "button"; b.textContent = rotulo;
        b.className = principal ? "btn cta" : "btn sec";
        b.addEventListener("click", function () { fecharModal(ov, valor, resolver); });
        return b;
      }
      row.appendChild(botao("Trabalhar nesta", "esta", true));
      row.appendChild(botao("Voltar para aquela", "aquela", false));
      row.appendChild(botao("Cancelar", "cancelar", false));
      box.appendChild(tit); box.appendChild(msg); box.appendChild(row); ov.appendChild(box);
      document.body.appendChild(ov);
    });
  }
  function mensagemDivergencia(ctx, salvo) {
    return "Você está em " + ctx.nome + ", mas o plugin estava trabalhando em " +
      texto(salvo.sequenceName || "outra sequência") + ". Trabalhar nesta ou voltar para aquela?";
  }
  function salvarEsta(ctx) {
    if (VIBE.projectStore && VIBE.projectStore.salvarAlvoMontagem) {
      VIBE.projectStore.salvarAlvoMontagem({ sequenceId: ctx.sequenceID,
        sequenceName: ctx.nome, provenance: "user" });
    }
    return ctx;
  }
  function voltarParaAquela(salvo, acao, token) {
    if (!VIBE.ponte || !VIBE.ponte.ativarSeq) {
      return Promise.reject(new Error("Não consegui voltar para a sequência anterior. Abra ela no Premiere e tente de novo."));
    }
    return Promise.resolve(VIBE.ponte.ativarSeq({ id: texto(salvo.sequenceId),
      nome: texto(salvo.sequenceName) })).then(function () {
        return fotografarParaAcao(acao, 2, token);
      }).then(function (ctx) {
        if (ctx.sequenceID !== texto(salvo.sequenceId)) {
          throw new Error("O Premiere não abriu a sequência anterior. Nada foi alterado.");
        }
        return ctx;
      });
  }
  // ST (26/08): origem e suas sequências de trabalho são UMA família — estar
  // na decupagem com o vínculo salvo na ST (ou vice-versa) não é divergência
  function mesmaFamiliaST(a, b) {
    try {
      return !!(VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.mesmaFamilia &&
        VIBE.sequenciaTrabalho.mesmaFamilia(a, b));
    } catch (e) { return false; }
  }
  function resolverVinculo(ctx, acao, opts, token) {
    opts = opts || {};
    if (opts.vinculo === false || !VIBE.projectStore || !VIBE.projectStore.alvoMontagemAtual) {
      return Promise.resolve(ctx);
    }
    var salvo = VIBE.projectStore.alvoMontagemAtual();
    if (!salvo || !texto(salvo.sequenceId) || texto(salvo.sequenceId) === ctx.sequenceID ||
        mesmaFamiliaST(texto(salvo.sequenceId), ctx.sequenceID)) {
      return Promise.resolve(ctx);
    }
    var mensagem = mensagemDivergencia(ctx, salvo);
    var confirmar = typeof opts.confirmarDivergencia === "function" ?
      opts.confirmarDivergencia : function () { return confirmarNaTela(ctx, salvo); };
    return Promise.resolve(confirmar(mensagem, copia(ctx), copiarObjeto(salvo))).then(function (escolha) {
      if (escolha === "esta") {
        return fotografarParaAcao(acao, 2, token).then(function (ctxAtual) {
          if (ctxAtual.sequenceID !== ctx.sequenceID ||
              (ctx.projectId && ctxAtual.projectId && ctxAtual.projectId !== ctx.projectId)) {
            throw new Error("A sequência ativa mudou enquanto você escolhia. Revise a timeline e tente de novo. Nada foi alterado.");
          }
          return salvarEsta(ctxAtual);
        });
      }
      if (escolha === "aquela") { return voltarParaAquela(salvo, acao, token); }
      throw new Error("Ação cancelada. Nenhuma sequência foi alterada.");
    });
  }
  function resolverAcao(acao, opts) {
    opts = opts || {};
    if (_suspenso) { return Promise.reject(erroCarregando()); }
    var token;
    try { token = iniciarTokenAcao(acao); }
    catch (inicioErro) { return Promise.reject(inicioErro); }
    var guarda = Promise.resolve(true);
    if (VIBE.projetoGuarda) {
      try { guarda = Promise.resolve(VIBE.projetoGuarda({ silencioso: true })); }
      catch (e) { guarda = Promise.reject(e); }
    }
    return guarda.then(function (ok) {
      if (ok === false) { throw new Error("Não consegui confirmar o projeto aberto. Tente de novo."); }
      if (_suspenso) { throw erroCarregando(); }
      return fotografarParaAcao(acao, 2, token);
    }).then(function (ctx) {
      return resolverVinculo(ctx, acao, opts, token);
    }).then(function (ctx) {
      validarToken(token);
      _acao = copia(ctx);
      var resolvido = copia(ctx);
      encerrarToken(token);
      return resolvido;
    }).then(null, function (erro) {
      encerrarToken(token);
      throw erro;
    });
  }

  function suspenderProjeto(projectId) {
    _lifecycleEpoch++;
    if (texto(projectId)) { registrarProjetoCanonico(projectId); }
    else { registrarProjetoDesconhecido(); }
    _prontidaoEpoch++;
    _fotografiaGeracao++;
    _suspenso = true; _projetoPendente = texto(projectId);
    _ultima = null; _acao = null;
    atualizarDerivados(null);
    emitir("projeto-trocando", { projectId: _projetoPendente });
  }
  function projetoPronto(projectId) {
    _lifecycleEpoch++;
    var id = texto(projectId || projetoAtualId());
    if (id) { registrarProjetoCanonico(id); }
    else { registrarProjetoDesconhecido(); }
    _prontidaoEpoch++;
    _fotografiaGeracao++;
    _suspenso = false; _projetoPendente = id;
    _ultima = null; _acao = null;
    atualizarDerivados(null);
    emitir("projeto-pronto", { projectId: _projetoPendente });
  }
  function encerrarAcao(ctx) {
    if (!_acao || !ctx || (_acao.projectId === ctx.projectId && _acao.sequenceID === ctx.sequenceID)) {
      _acao = null;
    }
  }
  function assinar(fn) {
    if (typeof fn === "function") { _ouvintes.push(fn); }
    return function () {
      var i = _ouvintes.indexOf(fn); if (i >= 0) { _ouvintes.splice(i, 1); }
    };
  }

  VIBE.sequenceContext = {
    fotografar: fotografar,
    capturar: fotografar,
    resolverAcao: resolverAcao,
    atual: function () { return copia(_ultima); },
    acaoAtual: function () { return copia(_acao); },
    encerrarAcao: encerrarAcao,
    assinar: assinar,
    suspenderProjeto: suspenderProjeto,
    projetoPronto: projetoPronto,
    pronto: function () { return !_suspenso; },
    diagnostico: function () { return { identidade: { known: _identidade.known,
      id: _identidade.id, epoch: _identidade.epoch }, prontidaoEpoch: _prontidaoEpoch,
      lifecycleEpoch: _lifecycleEpoch, tokensAtivos: contarTokensAtivos() }; },
    camadasDaSequencia: camadasDaSequencia,
    gradeDaSequencia: gradeDaSequencia,
    gradeOrfaPendente: gradeOrfaPendente,
    mensagemGradeOrfa: mensagemGradeOrfa,
    decidirGradeOrfa: decidirGradeOrfa,
    atualizarDerivados: atualizarDerivados
  };
})();
