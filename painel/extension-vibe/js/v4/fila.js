/* DECUPA.VIDEO v4 — fila.js
   Fila única dos trabalhos pesados do projeto. Guarda apenas estado e ordem:
   quem dispara continua sendo cada fluxo existente. A fila observa, persiste na
   seção aditiva "fila" do vibe_projeto.json e garante um só trabalho marcado
   como rodando por vez.

   Progresso muda em memória a cada atualização, mas vai ao disco com throttle.
   Mudanças de estado são gravadas na hora. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ponte = VIBE.ponte;
  var TIPOS = { proxies: true, transcricao: true, movimento: true, thumbs: true, diretor: true,
                preparacao: true, correcao: true, producao: true };
  // Fala 2.0 (25/09): a conversa de montagem da FALAS (falas-narrativa.js) roda
  // o narrativa_cli.py pelo cartão do rodapé (VIBE.livreNaFila, tipo «narrativa»)
  TIPOS.narrativa = true;
  var ESTADOS = { na_fila: true, rodando: true, interrompido: true, concluido: true, falha: true, cancelado: true };
  var ESTADOS_ITEM = { aguardando: true, movimento_ok: true, ritmo_ok: true, cache: true, erro: true };
  var ESPERA_SALVAR = 800;
  var ETAPAS = {
    "analisando fontes": 1,
    "pontuando candidatos": 2,
    "classificando takes": 3,
    "analisando takes com IA": 4,
    "gerando miniaturas": 4,
    "montando entrega": 5,
    "gravando resultado": 6
  };
  var ETAPA_TOTAL = 6;

  var _dados = { versao: 1, pausada: false, trabalhos: [] };
  var _ouvintes = [];
  var _inicios = {};
  var _iniciosLigados = false;
  var _salvarTimer = null;
  var _aguardandoProdutores = false;
  var _reidratadosPendentes = {};
  var _reidratacaoAlterou = false;
  var _reidratacaoGeracao = 0;
  var _seq = 0;

  function agora() { return Date.now ? Date.now() : new Date().getTime(); }
  function copiar(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function numero(v, padrao) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : (padrao || 0);
  }
  function progresso(p) {
    p = p || {};
    var total = numero(p.total, 0);
    var feito = numero(p.feito, 0);
    if (total > 0 && feito > total) { feito = total; }
    return { feito: feito, total: total };
  }
  // wp7b/B3: uma régua só. Quem SABE quantas etapas esta rodada tem manda —
  // a fila automatizada conhece as etapas ARMADAS (etapa 2 de 3) e passa os
  // índices explícitos. O dicionário fixo continua valendo para os jobs de
  // movimento da Livre/Manual, que sempre percorrem as mesmas 6 sub-etapas;
  // para o tipo producao ele NUNCA entra — era ele que punha um segundo
  // «etapa 4/6» no rodapé ao lado do «etapa 2 de 4» do cartão.
  function aplicarEtapa(trab, valor, indice, total) {
    var etapa = String(valor == null ? "" : valor).replace(/^\s+|\s+$/g, "");
    if (!etapa) {
      delete trab.etapa; delete trab.etapaIndice; delete trab.etapaTotal;
      return;
    }
    trab.etapa = etapa;
    var ix = Number(indice), tot = Number(total);
    if (isFinite(ix) && ix > 0 && isFinite(tot) && tot > 0) {
      trab.etapaIndice = ix;
      trab.etapaTotal = tot;
      return;
    }
    if (trab.tipo !== "producao" && ETAPAS.hasOwnProperty(etapa)) {
      trab.etapaIndice = ETAPAS[etapa];
      trab.etapaTotal = ETAPA_TOTAL;
    } else {
      delete trab.etapaIndice; delete trab.etapaTotal;
    }
  }
  function normalizarItens(lista) {
    if (!(lista instanceof Array)) { return []; }
    var vistos = {}, out = [];
    for (var i = 0; i < lista.length; i++) {
      var raw = lista[i] || {}, id = String(raw.id == null ? "" : raw.id);
      if (!id || vistos[id]) { continue; }
      vistos[id] = true;
      out.push({
        id: id,
        nome: String(raw.nome || id),
        estado: ESTADOS_ITEM[raw.estado] ? raw.estado : "aguardando"
      });
    }
    return out;
  }
  function itemTerminado(item) {
    return item && (item.estado === "ritmo_ok" || item.estado === "cache" || item.estado === "erro");
  }
  function recontarItens(trab) {
    if (!trab || !trab.itens || !trab.itens.length) { return; }
    var feitos = 0;
    for (var i = 0; i < trab.itens.length; i++) {
      if (itemTerminado(trab.itens[i])) { feitos++; }
    }
    // Quando o motor envia um rotulo, `progresso` passa a ser da etapa atual.
    // A regua por arquivo continua sendo calculada dos itens, sem clobberar a
    // etapa que o editor esta vendo.
    if (trab.etapa) { return; }
    trab.progresso = { feito: feitos, total: trab.itens.length };
  }
  function achar(id) {
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (_dados.trabalhos[i].id === id) { return _dados.trabalhos[i]; }
    }
    return null;
  }
  function rodando() {
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (_dados.trabalhos[i].estado === "rodando") { return _dados.trabalhos[i]; }
    }
    return null;
  }
  function proximo() {
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (_dados.trabalhos[i].estado === "na_fila") { return _dados.trabalhos[i]; }
    }
    return null;
  }
  function terminal(estado) {
    return estado === "concluido" || estado === "falha" || estado === "cancelado";
  }
  // interrompido não é terminal (ainda aceita ação), mas conta pro histórico
  var VALIDADE_INTERROMPIDO_MS = 48 * 60 * 60 * 1000;
  // WP6 (gravação de 25/08): uma recusa antiga não é notícia para sempre —
  // a tentativa nova do MESMO tipo substitui a falha anterior, e falha com
  // mais de 48 h vence como o interrompido (o «O plano trouxe 48 cortes…»
  // do Diretor ficou fixo no rodapé por dias, atravessando outras filas)
  var VALIDADE_FALHA_MS = 48 * 60 * 60 * 1000;
  function superarFalhasAntigas(tipo) {
    var antes = _dados.trabalhos.length;
    _dados.trabalhos = _dados.trabalhos.filter(function (t) {
      return !(t.estado === "falha" && t.tipo === tipo);
    });
    return _dados.trabalhos.length !== antes;
  }
  function contaNoHistorico(estado) {
    return terminal(estado) || estado === "interrompido";
  }
  // Mantem ativos e apenas o historico recente; a fila nao cresce para sempre.
  // R4 (rodada B): interrompido tem VALIDADE — vencido morre como os terminais
  // e, dentro do prazo, entra no teto dos 30 (mapa §5.5: fim das linhas mortas).
  function podarHistorico() {
    var finais = [], manter = {}, mudou = false, corte = agora();
    _dados.trabalhos = _dados.trabalhos.filter(function (t) {
      if (t.estado === "interrompido" && t.expiraEm > 0 && t.expiraEm <= corte) {
        mudou = true; return false;
      }
      if (t.estado === "falha" && (t.atualizadoEm || 0) > 0 &&
          (t.atualizadoEm || 0) + VALIDADE_FALHA_MS <= corte) {
        mudou = true; return false;
      }
      return true;
    });
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (contaNoHistorico(_dados.trabalhos[i].estado)) { finais.push(_dados.trabalhos[i]); }
    }
    if (finais.length <= 30) { return mudou; }
    finais.sort(function (a, b) { return (a.atualizadoEm || 0) - (b.atualizadoEm || 0); });
    for (var j = Math.max(0, finais.length - 30); j < finais.length; j++) { manter[finais[j].id] = true; }
    _dados.trabalhos = _dados.trabalhos.filter(function (t) {
      if (!contaNoHistorico(t.estado) || manter[t.id]) { return true; }
      mudou = true; return false;
    });
    return mudou;
  }
  function avisar() {
    var lista = listar();
    for (var i = 0; i < _ouvintes.length; i++) {
      try { _ouvintes[i](lista, _dados.pausada); } catch (e) {}
    }
  }
  function secao() {
    podarHistorico();
    return { versao: 1, pausada: _dados.pausada, trabalhos: copiar(_dados.trabalhos) };
  }
  function salvarAgora(usarWriterLegado) {
    if (_salvarTimer) { clearTimeout(_salvarTimer); _salvarTimer = null; }
    try {
      if (!usarWriterLegado && VIBE.projectStore &&
          typeof VIBE.projectStore.transacionar === "function") {
        VIBE.projectStore.transacionar(function () { return { fila: secao() }; });
      } else if (ponte && ponte.salvarMemoria) { ponte.salvarMemoria({ fila: secao() }); }
    }
    catch (e) {
      try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("Não consegui salvar a fila deste projeto; confira se ele está salvo.", "erro"); } } catch (eToast) {}
    }
  }
  function salvarDepois() {
    if (_salvarTimer) { return; }
    _salvarTimer = setTimeout(function () {
      _salvarTimer = null;
      salvarAgora();
    }, ESPERA_SALVAR);
  }
  function promover() {
    if (_aguardandoProdutores || _dados.pausada || rodando()) { return null; }
    var trab = proximo();
    if (trab) {
      trab.estado = "rodando";
      trab.atualizadoEm = agora();
      if (!(trab.iniciadoEm > 0)) { trab.iniciadoEm = trab.atualizadoEm; }
    }
    return trab;
  }
  function validarNovo(dados) {
    if (!dados || typeof dados !== "object") { throw new Error("Informe o trabalho que entra na fila."); }
    if (!TIPOS[dados.tipo]) { throw new Error("Esse tipo de trabalho não pertence à fila."); }
    if (dados.origem !== "voce" && dados.origem !== "corrente") {
      throw new Error("Informe se o trabalho foi pedido por você ou pela corrente.");
    }
    if (!String(dados.rotulo || "").replace(/^\s+|\s+$/g, "")) {
      throw new Error("Dê um nome claro ao trabalho.");
    }
    contratoDoPlano(dados);
  }
  function temCampoPlano(dados) {
    return dados && (dados.editPlanId != null || dados.projectRevision != null ||
      dados.targetSequenceId != null || dados.idempotencyKey != null);
  }
  function contratoDoPlano(dados) {
    if (!temCampoPlano(dados)) { return null; }
    var planId = String(dados.editPlanId || "").replace(/^\s+|\s+$/g, "");
    var sequenceId = String(dados.targetSequenceId || "").replace(/^\s+|\s+$/g, "");
    var chave = String(dados.idempotencyKey || "").replace(/^\s+|\s+$/g, "");
    var rev = Number(dados.projectRevision);
    if (!planId) { throw new Error("O trabalho precisa referenciar o plano de edição."); }
    if (!isFinite(rev) || rev < 0 || Math.floor(rev) !== rev) {
      throw new Error("O trabalho precisa informar a revisão do projeto.");
    }
    if (!sequenceId) { throw new Error("O trabalho precisa informar a sequência de destino."); }
    if (!chave) { throw new Error("O trabalho precisa de uma chave de idempotência."); }
    return {
      editPlanId: planId, projectRevision: rev,
      targetSequenceId: sequenceId, idempotencyKey: chave
    };
  }
  function aplicarContratoDoPlano(trab, contrato) {
    if (!contrato) { return trab; }
    trab.editPlanId = contrato.editPlanId;
    trab.projectRevision = contrato.projectRevision;
    trab.targetSequenceId = contrato.targetSequenceId;
    trab.idempotencyKey = contrato.idempotencyKey;
    return trab;
  }
  function acharPorIdempotencia(chave) {
    if (!chave) { return null; }
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (_dados.trabalhos[i].idempotencyKey === chave) { return _dados.trabalhos[i]; }
    }
    return null;
  }
  function idNovo(tipo) {
    _seq++;
    return "fila-" + tipo + "-" + agora() + "-" + _seq;
  }

  function registrar(dados) {
    validarNovo(dados);
    var contrato = contratoDoPlano(dados);
    var repetido = contrato ? acharPorIdempotencia(contrato.idempotencyKey) : null;
    if (repetido) { return copiar(repetido); }
    var id = String(dados.id || idNovo(dados.tipo));
    var existente = achar(id);
    var t = agora();
    if (existente) {
      existente.rotulo = String(dados.rotulo);
      existente.origem = dados.origem;
      existente.progresso = progresso(dados.progresso || existente.progresso);
      if (dados.etapa != null) {
        aplicarEtapa(existente, dados.etapa, dados.etapaIndice, dados.etapaTotal);
      }
      if (dados.itens instanceof Array) {
        existente.itens = normalizarItens(dados.itens);
        recontarItens(existente);
      }
      aplicarContratoDoPlano(existente, contrato);
      existente.atualizadoEm = t;
      salvarAgora();
      avisar();
      return copiar(existente);
    }
    superarFalhasAntigas(dados.tipo);
    var trab = {
      id: id,
      tipo: dados.tipo,
      rotulo: String(dados.rotulo),
      origem: dados.origem,
      estado: "na_fila",
      progresso: progresso(dados.progresso),
      itens: normalizarItens(dados.itens),
      criadoEm: t,
      atualizadoEm: t,
      iniciadoEm: 0,
      erro: null
    };
    if (dados.etapa != null) {
      aplicarEtapa(trab, dados.etapa, dados.etapaIndice, dados.etapaTotal);
    }
    aplicarContratoDoPlano(trab, contrato);
    recontarItens(trab);
    _dados.trabalhos.push(trab);
    promover();
    salvarAgora();
    avisar();
    return copiar(trab);
  }

  /* Registra o cartao agora, mas entrega o executor somente quando ele for o
     unico trabalho marcado como rodando. A closure vive apenas nesta pagina;
     a reidratacao continua tratando trabalhos sem executor como interrompidos. */
  function acompanharInicios() {
    if (_iniciosLigados) { return; }
    _iniciosLigados = true;
    _ouvintes.push(function (lista) {
      for (var id in _inicios) {
        if (!_inicios.hasOwnProperty(id)) { continue; }
        var achado = null;
        for (var i = 0; i < lista.length; i++) {
          if (lista[i].id === id) { achado = lista[i]; break; }
        }
        if (!achado || terminal(achado.estado) || achado.estado === "interrompido") {
          delete _inicios[id];
        } else if (achado.estado === "rodando") {
          var iniciar = _inicios[id];
          delete _inicios[id];
          (function (fn, ident) {
            setTimeout(function () { fn(ident); }, 0);
          }(iniciar, id));
        }
      }
    });
  }
  function registrarComInicio(dados, iniciar) {
    var trab = registrar(dados);
    if (!trab || typeof iniciar !== "function") { return trab; }
    if (trab.estado === "rodando") {
      setTimeout(function () { iniciar(trab.id); }, 0);
    } else if (!terminal(trab.estado) && trab.estado !== "interrompido") {
      acompanharInicios();
      _inicios[trab.id] = iniciar;
    }
    return trab;
  }

  function atualizar(id, novo, rotulo) {
    var trab = achar(String(id || ""));
    if (!trab || terminal(trab.estado) || trab.estado === "interrompido") {
      return null;
    }
    novo = novo || {};
    if (novo.progresso || novo.feito != null || novo.total != null) {
      trab.progresso = progresso(novo.progresso || novo);
    }
    if (novo.etapa != null) {
      aplicarEtapa(trab, novo.etapa, novo.etapaIndice, novo.etapaTotal);
    }
    if (novo.itens instanceof Array) {
      trab.itens = normalizarItens(novo.itens);
      recontarItens(trab);
    }
    if (novo.etaSeg != null) { trab.etaSeg = numero(novo.etaSeg, 0); }
    if (novo.decorridoSeg != null) { trab.decorridoSeg = numero(novo.decorridoSeg, 0); }
    if (novo.arquivoAtual != null) { trab.arquivoAtual = String(novo.arquivoAtual || ""); }
    if (rotulo || novo.rotulo) { trab.rotulo = String(rotulo || novo.rotulo); }
    trab.atualizadoEm = agora();
    salvarDepois();
    avisar();
    return copiar(trab);
  }

  function atualizarItem(id, novo) {
    var trab = achar(String(id || ""));
    if (!trab || terminal(trab.estado) || trab.estado === "interrompido" || !novo) { return null; }
    var itemId = String(novo.id == null ? "" : novo.id), item = null;
    for (var i = 0; i < trab.itens.length; i++) {
      if (trab.itens[i].id === itemId) { item = trab.itens[i]; break; }
    }
    if (!item || !ESTADOS_ITEM[novo.estado]) { return null; }
    item.estado = novo.estado;
    if (novo.nome) { item.nome = String(novo.nome); }
    recontarItens(trab);
    trab.atualizadoEm = agora();
    salvarDepois();
    avisar();
    return copiar(trab);
  }

  function terminar(id, estado, erro, pausar) {
    var trab = achar(String(id || ""));
    if (!trab || !ESTADOS[estado] || terminal(trab.estado)) {
      return null;
    }
    // O pedido de cancelamento nao e o fim do executor. Enquanto a ponte ainda
    // confirma a parada, um callback tardio nao pode promover sucesso/falha.
    if (trab.cancelamentoPendente && estado !== "cancelado") { return null; }
    var eraAtual = trab.estado === "rodando";
    delete trab.cancelamentoPendente;
    trab.estado = estado;
    trab.erro = estado === "falha" ? String(erro || "Não consegui concluir este trabalho.") : null;
    if (estado === "concluido" && trab.progresso.total > 0) { trab.progresso.feito = trab.progresso.total; }
    trab.atualizadoEm = agora();
    if (pausar) { _dados.pausada = true; }
    if (eraAtual && !_dados.pausada) { promover(); }
    podarHistorico();
    salvarAgora();
    avisar();
    return copiar(trab);
  }

  function concluir(id) { return terminar(id, "concluido", null, false); }
  function falhar(id, erro, pausar) { return terminar(id, "falha", erro, pausar === true); }
  function resolverFalha(id) {
    var trab = achar(String(id || ""));
    if (!trab || trab.estado !== "falha") { return null; }
    trab.estado = "concluido";
    trab.erro = null;
    if (trab.progresso.total > 0) { trab.progresso.feito = trab.progresso.total; }
    trab.atualizadoEm = agora();
    salvarAgora();
    avisar();
    return copiar(trab);
  }
  function processoAindaOcupado() {
    try { return !!(ponte && typeof ponte.ocupado === "function" && ponte.ocupado()); }
    catch (e) { return false; }
  }
  function pedirCancelamento(trab, pausar) {
    if (!trab || terminal(trab.estado)) { return null; }
    if (pausar) { _dados.pausada = true; }
    if (trab.estado === "rodando" && processoAindaOcupado()) {
      trab.cancelamentoPendente = true;
      trab.atualizadoEm = agora();
      salvarAgora(); avisar();
      return copiar(trab);
    }
    return terminar(trab.id, "cancelado", null, pausar);
  }
  function cancelar(id) {
    var atual = rodando();
    if (!atual || (id && atual.id !== String(id))) { return null; }
    return pedirCancelamento(atual, true);
  }
  // descarta um trabalho ESPECÍFICO, esteja ele rodando ou só aguardando na fila
  // (cancelar() só pega o que está rodando). Usado pra limpar a corrente inteira.
  function descartar(id) { return pedirCancelamento(achar(String(id || "")), false); }
  function continuar() {
    var atual = rodando();
    if (atual && atual.cancelamentoPendente) { return null; }
    var mudou = _dados.pausada;
    _dados.pausada = false;
    var trab = promover();
    if (mudou || trab) {
      salvarAgora();
      avisar();
    }
    return trab ? copiar(trab) : null;
  }
  function reenfileirar(id) {
    // O executor era uma funcao viva da pagina anterior e nao sobrevive ao
    // fechamento. Sem ele, mudar para na_fila seria fingir uma retomada.
    return null;
  }
  // A versao irma do Diretor so ganha um sequenceID real depois que o editor
  // confirma a previa. Mantemos o MESMO job/plano e trocamos apenas o destino
  // que acabou de nascer; criar outro job aqui quebraria a idempotencia.
  function vincularPlano(id, dados) {
    var trab = achar(id), patch = dados || {}, contrato;
    if (!trab) { return null; }
    contrato = contratoDoPlano({
      editPlanId: patch.editPlanId != null ? patch.editPlanId : trab.editPlanId,
      projectRevision: patch.projectRevision != null ? patch.projectRevision : trab.projectRevision,
      targetSequenceId: patch.targetSequenceId != null ? patch.targetSequenceId : trab.targetSequenceId,
      idempotencyKey: patch.idempotencyKey != null ? patch.idempotencyKey : trab.idempotencyKey
    });
    aplicarContratoDoPlano(trab, contrato);
    trab.atualizadoEm = agora();
    salvarAgora(); avisar();
    return copiar(trab);
  }
  function listar() { return copiar(_dados.trabalhos); }

  function normalizar(raw) {
    if (!raw || !TIPOS[raw.tipo] || !ESTADOS[raw.estado]) { return null; }
    if (raw.origem !== "voce" && raw.origem !== "corrente") { return null; }
    if (!raw.id || !raw.rotulo) { return null; }
    var criado = numero(raw.criadoEm, agora());
    var trab = {
      id: String(raw.id), tipo: raw.tipo, rotulo: String(raw.rotulo), origem: raw.origem,
      estado: raw.estado, progresso: progresso(raw.progresso), itens: normalizarItens(raw.itens),
      criadoEm: criado, atualizadoEm: numero(raw.atualizadoEm, criado),
      iniciadoEm: numero(raw.iniciadoEm, 0),
      erro: raw.estado === "falha" ? String(raw.erro || "Não consegui concluir este trabalho.") :
        raw.estado === "interrompido" ? String(raw.erro || "O painel fechou antes de terminar. Abra a ferramenta e rode de novo.") : null
    };
    if (raw.cancelamentoPendente === true) { trab.cancelamentoPendente = true; }
    try { aplicarContratoDoPlano(trab, contratoDoPlano(raw)); }
    catch (ePlano) { return null; }
    if (raw.etapa != null) {
      aplicarEtapa(trab, raw.etapa, raw.etapaIndice, raw.etapaTotal);
    }
    if (raw.estado === "interrompido" && numero(raw.expiraEm, 0) > 0) {
      trab.expiraEm = numero(raw.expiraEm, 0);
    }
    recontarItens(trab);
    return trab;
  }
  // Trabalhos cujo executor e uma closure viva do fluxo (guardada so em
  // _filaPesadosAguardando): nao sobrevivem ao reload e nao tem retomada
  // derivavel como a corrente (que se reconstroi sozinha em filaContinuar).
  // Ao reidratar viram "interrompido", nunca "rodando" fantasma.
  // "producao" (FILA AUTOMATIZADA, F5b) tambem roda numa corrente destacada:
  // sobrevive ao reload; a reconciliacao dele e do painel Produzir, pelo
  // heartbeat do plano — nunca do reconciliarPreparacao.
  function executorSobreviveAoPainel(tipo) {
    return tipo === "preparacao" || tipo === "producao";
  }
  function interromperSemExecutor(trab, mensagem) {
    delete trab.cancelamentoPendente;
    trab.estado = "interrompido";
    trab.erro = mensagem || "O painel fechou antes de terminar. Abra a ferramenta e rode de novo.";
    trab.atualizadoEm = agora();
    trab.expiraEm = trab.atualizadoEm + VALIDADE_INTERROMPIDO_MS;
  }
  function pausaTemTrabalhoRetomavel() {
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      if (_dados.trabalhos[i].estado === "na_fila" &&
          executorSobreviveAoPainel(_dados.trabalhos[i].tipo)) {
        return true;
      }
    }
    return false;
  }
  function reidratar(interromperRodando, silencioso, aguardarProdutores) {
    var salva = null;
    _aguardandoProdutores = aguardarProdutores === true;
    _reidratadosPendentes = {};
    _reidratacaoAlterou = false;
    try {
      if (VIBE.projectStore && typeof VIBE.projectStore.lerProjeto === "function") {
        salva = (VIBE.projectStore.lerProjeto() || {}).fila;
      } else { salva = ponte && ponte.lerMemoria ? (ponte.lerMemoria() || {}).fila : null; }
    } catch (e) {}
    _dados = { versao: 1, pausada: !!(salva && salva.pausada), trabalhos: [] };
    var lista = salva && salva.trabalhos instanceof Array ? salva.trabalhos : [];
    var viuRodando = false, alterou = false;
    for (var i = 0; i < lista.length; i++) {
      var trab = normalizar(lista[i]);
      if (!trab) { continue; }
      // Estado salvo e executor vivo sao coisas diferentes. Toda closure desta
      // pagina morreu no reload; so a Preparacao pode provar continuidade por
      // um plano real em disco, conferido depois por sincronizarProdutores.
      if (interromperRodando && !executorSobreviveAoPainel(trab.tipo) &&
          trab.estado === "rodando") {
        interromperSemExecutor(trab, trab.tipo === "diretor" ?
          "A montagem parou quando o Premiere fechou. Abra Montar e rode o Diretor de novo." :
          "O painel fechou e este trabalho perdeu o executor. Abra a ferramenta e rode de novo.");
        alterou = true;
      } else if (interromperRodando && !executorSobreviveAoPainel(trab.tipo) &&
                 trab.estado === "na_fila") {
        // A corrente pode ter uma retomada derivavel. Segure sem promover;
        // sincronizarProdutores confirma o id ou o torna interrompido.
        _reidratadosPendentes[trab.id] = true;
      } else if (trab.estado === "rodando") {
        if (viuRodando || _dados.pausada) { trab.estado = "na_fila"; alterou = true; }
        else { viuRodando = true; }
      }
      // interrompido de sessões antigas (sem prazo) ganha validade a partir do
      // último sinal de vida — vencido cai na poda logo abaixo
      if (trab.estado === "interrompido" && !(trab.expiraEm > 0)) {
        trab.expiraEm = (trab.atualizadoEm || agora()) + VALIDADE_INTERROMPIDO_MS;
        alterou = true;
      }
      _dados.trabalhos.push(trab);
    }
    // A pausa existe para um restante retomavel da corrente. Se so sobrou um
    // Diretor cuja closure morreu (agora interrompido), persistir pausada=true
    // prenderia toda montagem nova mesmo depois de tirar o item antigo.
    if (!_aguardandoProdutores && _dados.pausada && !pausaTemTrabalhoRetomavel()) {
      _dados.pausada = false;
      alterou = true;
    }
    if (!viuRodando && !_dados.pausada && promover()) { alterou = true; }
    if (podarHistorico()) { alterou = true; }
    // Reidratação é reconciliação automática, não a primeira ação explícita do
    // editor. Mantém o writer legado aqui para não promover schema só ao abrir.
    if (alterou) {
      if (_aguardandoProdutores) { _reidratacaoAlterou = true; }
      else { salvarAgora(true); }
    }
    if (!silencioso) { avisar(); }
    return listar();
  }

  // A Preparacao e a unica produtora cujo executor mora fora da pagina. Mesmo
  // assim, o retrato da fila so sobrevive quando o plano em disco confirma o
  // mesmo id. Esta etapa encerra o boot: descarta retratos velhos e so entao
  // permite promover o trabalho que tem produtor real.
  function reconciliarPreparacao(produtor) {
    var chave = String((produtor && produtor.filaId) ||
      (typeof produtor === "string" ? produtor : ""));
    var ids = produtor && produtor.aguardandoIds instanceof Array ? produtor.aguardandoIds : [];
    var permitidos = {}, alterou = _reidratacaoAlterou;
    var temEsperaReal = false;
    _reidratacaoAlterou = false;
    for (var p = 0; p < ids.length; p++) { permitidos[String(ids[p])] = true; }
    for (var i = 0; i < _dados.trabalhos.length; i++) {
      var trab = _dados.trabalhos[i];
      if (trab.tipo !== "preparacao" ||
          (trab.estado !== "rodando" && trab.estado !== "na_fila")) { continue; }
      if (!chave || trab.id !== chave) {
        interromperSemExecutor(trab,
          "Não encontrei o plano desta preparação depois de reabrir. Abra Produzir ▸ Brutos e confira antes de começar outra.");
        alterou = true;
      } else {
        if (trab.estado !== "rodando") {
          trab.estado = "rodando";
          trab.atualizadoEm = agora();
          if (!(trab.iniciadoEm > 0)) { trab.iniciadoEm = trab.atualizadoEm; }
          alterou = true;
        }
      }
    }
    for (var id in _reidratadosPendentes) {
      if (!_reidratadosPendentes.hasOwnProperty(id)) { continue; }
      var pendente = achar(id);
      if (!pendente || pendente.estado !== "na_fila") { continue; }
      if (permitidos[id]) { temEsperaReal = true; }
      else {
        interromperSemExecutor(pendente,
          "O painel fechou antes de este trabalho começar. Abra a ferramenta e rode de novo.");
        alterou = true;
      }
    }
    _reidratadosPendentes = {};
    _aguardandoProdutores = false;
    if (temEsperaReal && !_dados.pausada) {
      _dados.pausada = true;
      alterou = true;
    } else if (!temEsperaReal && _dados.pausada) {
      _dados.pausada = false;
      alterou = true;
    }
    if (!_dados.pausada && promover()) { alterou = true; }
    if (podarHistorico()) { alterou = true; }
    if (alterou) {
      if (_aguardandoProdutores) { _reidratacaoAlterou = true; }
      else { salvarAgora(true); }
    }
    avisar();
    return listar();
  }

  VIBE.fila = {
    registrar: registrar,
    registrarComInicio: registrarComInicio,
    atualizar: atualizar,
    atualizarItem: atualizarItem,
    concluir: concluir,
    falhar: falhar,
    resolverFalha: resolverFalha,
    cancelar: cancelar,
    descartar: descartar,
    continuar: continuar,
    reenfileirar: reenfileirar,
    vincularPlano: vincularPlano,
    listar: listar,
    reidratar: reidratar,
    reconciliarPreparacao: reconciliarPreparacao,
    pausada: function () { return _dados.pausada; },
    assinar: function (fn) { if (typeof fn === "function") { _ouvintes.push(fn); } return fn; }
  };

  var _identidadePronta = false;
  var _filaPronta = Promise.resolve([]);
  function sincronizarProdutores(lista, geracao) {
    var atualizou = null;
    if (geracao !== _reidratacaoGeracao) { return Promise.resolve(listar()); }
    try {
      if (VIBE.filaFluxos && typeof VIBE.filaFluxos.sincronizarPreparacao === "function") {
        atualizou = VIBE.filaFluxos.sincronizarPreparacao();
      }
    } catch (e) {}
    // O produtor normal devolve um retrato sincrono. Reconciliar aqui evita
    // que cliques feitos no mesmo tick do boot encontrem a fila artificialmente
    // bloqueada. Produtores realmente assincronos continuam aguardados abaixo.
    if (!atualizou || typeof atualizou.then !== "function") {
      return Promise.resolve(geracao === _reidratacaoGeracao ?
        reconciliarPreparacao(atualizou) : listar());
    }
    return Promise.resolve(atualizou).then(function (produtor) {
      return geracao === _reidratacaoGeracao ? reconciliarPreparacao(produtor) : listar();
    }, function () {
      return geracao === _reidratacaoGeracao ? reconciliarPreparacao(null) : listar();
    });
  }
  function aoTrocarProjeto() {
    var geracao = ++_reidratacaoGeracao;
    if (_salvarTimer) { clearTimeout(_salvarTimer); _salvarTimer = null; }
    // Descarta a RAM antiga sem salvar: o proximo salvar deve pertencer ao novo
    // projeto, depois que a memoria dele for lida.
    _dados = { versao: 1, pausada: false, trabalhos: [] };
    _inicios = {};
    _identidadePronta = true;
    _filaPronta = sincronizarProdutores(reidratar(true, true, true), geracao);
  }
  try {
    if (VIBE.estado && VIBE.estado.assinarProjeto) { VIBE.estado.assinarProjeto(aoTrocarProjeto); }
  } catch (eProjeto) {}
  function iniciarReidrata() {
    var geracao = ++_reidratacaoGeracao;
    if (ponte && typeof ponte.projetoInfo === "function") {
      _filaPronta = Promise.resolve(ponte.projetoInfo()).then(function () {
        if (geracao !== _reidratacaoGeracao) { return listar(); }
        _identidadePronta = true;
        return reidratar(true, true, true);
      }, function () {
        if (geracao !== _reidratacaoGeracao) { return listar(); }
        _identidadePronta = true;
        return reidratar(true, true, true);
      }).then(function (lista) { return sincronizarProdutores(lista, geracao); });
    } else {
      // Ambiente de teste sem host do Premiere: nao ha identidade para aguardar.
      _identidadePronta = true;
      _filaPronta = sincronizarProdutores(reidratar(true, true, true), geracao);
    }
  }
  VIBE.fila.pronto = function () { return _filaPronta; };
  VIBE.fila.ativarProjeto = iniciarReidrata;
  VIBE.fila.reidratar = function () {
    if (!_identidadePronta) { return []; }
    _reidratacaoGeracao += 1;
    reidratar(true, true, true);
    return reconciliarPreparacao(null);
  };
  // Harness/dev não tem botão de sincronização nem projeto real. No CEP, a
  // ativação vem exclusivamente do clique explícito no topo.
  if (!VIBE.env || !VIBE.env.isCEP) { iniciarReidrata(); }
})();
