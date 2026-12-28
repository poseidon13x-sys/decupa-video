/* DECUPA.VIDEO v4 — runtime da ferramenta Transição IA.
   Estado, memória, captura, OpenRouter, retomada e mock ficam independentes
   da porta visual, montada por outra fatia. IIFE ES5, sem ponte paralela. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.gen = VIBE.gen || {};

  var api = VIBE.gen.api;
  var prompt = VIBE.gen.prompt;
  var estadoApi = VIBE.gen.estado;
  var ponte = VIBE.ponte;
  var env = VIBE.env || { isCEP: false, fs: null };
  var cfg = VIBE.config || { TMP: "/tmp/decupar_work" };
  var fs = env.fs;
  var https = null;
  if (env.isCEP && window.cep_node && window.cep_node.require) {
    try { https = window.cep_node.require("https"); } catch (eHttps) {}
  }

  var TICKS_SEG = 254016000000;
  var LADO_MAX_FRAME_API = 1920;
  var CACHE_MODELOS_ARQUIVO = "gen-cache-modelos.json";
  var CACHE_MODELOS_TTL_MS = 3600000;
  var FALHA_SEM_SEQUENCIA = "gen-sem-sequencia";
  var estado = estadoApi.criarEstado();
  var catalogo = { quando: 0, video: [], visao: [] };
  var caminhos = null;
  var jobsStore = null;
  var cliente = null;
  var chaveDoCliente = null;   // qual chave do .env o `cliente` atual carrega
  var remontandoCliente = false;
  var infoSeq = null;
  var jobAberto = null;
  var pollAtivos = {};
  var assinantes = [];
  var contadorCaptura = 0;
  var capturaAtiva = false;
  var inicioPromessa = null;
  var cargaCatalogo = null;
  var memoriaFs = {};
  var runtime = null;
  var portaAtual = null;
  var overlayAtual = null;
  var rascunhoTimer = null;
  var projetoAtivoId = "";
  var epocaProjeto = 0;

  function erroProjetoMudou() {
    return new Error("O projeto mudou enquanto a Transição IA trabalhava. A resposta antiga foi ignorada.");
  }

  function contextoProjeto() {
    garantirCliente();
    return {
      epoca: epocaProjeto,
      projectId: projetoAtivoId,
      estado: estado,
      caminhos: caminhos,
      jobsStore: jobsStore,
      cliente: cliente,
      infoSeq: infoSeq
    };
  }

  function contextoAindaAtivo(ctx) {
    return !!(ctx && ctx.epoca === epocaProjeto && ctx.projectId === projetoAtivoId &&
      ctx.estado === estado && ctx.jobsStore === jobsStore && ctx.caminhos === caminhos);
  }

  function exigirContextoAtivo(ctx) {
    if (!contextoAindaAtivo(ctx)) { throw erroProjetoMudou(); }
    return ctx;
  }

  function cancelarTimersProjeto() {
    var id;
    for (id in pollAtivos) {
      if (Object.prototype.hasOwnProperty.call(pollAtivos, id) && pollAtivos[id] !== true) {
        clearTimeout(pollAtivos[id]);
      }
    }
    pollAtivos = {};
    if (rascunhoTimer) { clearTimeout(rascunhoTimer); rascunhoTimer = null; }
  }

  function limparProjetoAtivo(preservarInicio) {
    epocaProjeto += 1;
    cancelarTimersProjeto();
    try { fecharPrevia(); } catch (ePrevia) {}
    projetoAtivoId = "";
    caminhos = null;
    jobsStore = null;
    cliente = null;
    chaveDoCliente = null;
    infoSeq = null;
    jobAberto = null;
    capturaAtiva = false;
    cargaCatalogo = null;
    if (!preservarInicio) { inicioPromessa = null; }
    estado = estadoApi.criarEstado();
    emitir("captura", { ocupada: false });
    emitir("geracao", { ocupada: false });
    emitir("prompt", { ocupada: false });
    emitir("estado", estado);
  }

  function fsDeMock() {
    return {
      readFileSync: function (arquivo) {
        if (!Object.prototype.hasOwnProperty.call(memoriaFs, arquivo)) {
          var erro = new Error("arquivo não encontrado");
          erro.code = "ENOENT";
          throw erro;
        }
        return memoriaFs[arquivo];
      },
      writeFileSync: function (arquivo, conteudo) { memoriaFs[arquivo] = String(conteudo); },
      mkdirSync: function () {},
      existsSync: function (arquivo) { return Object.prototype.hasOwnProperty.call(memoriaFs, arquivo); }
    };
  }

  function fsDisponivel() { return fs || fsDeMock(); }

  function paraFS(caminho) { return String(caminho || "").replace(/\\/g, "/"); }

  function urlArquivo(caminho) {
    return "file:///" + encodeURI(paraFS(caminho)).replace(/#/g, "%23");
  }

  function lerJson(caminho) {
    var fsAtual = fsDisponivel();
    try { return JSON.parse(fsAtual.readFileSync(caminho, "utf8")); }
    catch (eLeitura) { return null; }
  }

  function gravarJson(caminho, dados) {
    var fsAtual = fsDisponivel();
    var pasta = String(caminho || "").replace(/[\\\/][^\\\/]*$/, "");
    try {
      if (pasta) { fsAtual.mkdirSync(pasta, { recursive: true }); }
      fsAtual.writeFileSync(caminho, JSON.stringify(dados, null, 2), "utf8");
      return true;
    } catch (eGravacao) { return false; }
  }

  function copiar(base) {
    var resultado = {}, k;
    for (k in (base || {})) {
      if (Object.prototype.hasOwnProperty.call(base, k)) { resultado[k] = base[k]; }
    }
    return resultado;
  }

  function ajustes() {
    var memoria = {}, salvo = {}, secoesSalvas = {}, secoes;
    try { memoria = ponte && ponte.lerMemoria ? (ponte.lerMemoria() || {}) : {}; }
    catch (eMemoria) { memoria = {}; }
    salvo = ((memoria.livre_ajustes || {}).gen || {});
    secoesSalvas = salvo.secoes || {};
    secoes = {
      origem: secoesSalvas.origem !== false,
      prompt: secoesSalvas.prompt !== false,
      geracao: secoesSalvas.geracao !== false,
      historico: secoesSalvas.historico !== false
    };
    return {
      modeloVideo: String(salvo.modeloVideo || ""),
      modeloPrompt: String(salvo.modeloPrompt || "google/gemini-2.5-flash"),
      duracao: Number(salvo.duracao) > 0 ? Number(salvo.duracao) : 4,
      resolucao: String(salvo.resolucao || "720p"),
      framesPorLado: Number(salvo.framesPorLado) >= 1 && Number(salvo.framesPorLado) <= 3 ?
        Math.floor(Number(salvo.framesPorLado)) : 3,
      rascunho: String(salvo.rascunho || ""),
      secoes: secoes
    };
  }

  function salvarAjustes(patch) {
    var atual = ajustes();
    var novo = {}, k;
    for (k in atual) { if (atual.hasOwnProperty(k)) { novo[k] = atual[k]; } }
    for (k in patch) { if (patch.hasOwnProperty(k)) { novo[k] = patch[k]; } }
    ponte.salvarMemoria({ livre_ajustes: { gen: novo } });
    return novo;
  }

  function chaveApi() {
    if (!VIBE.ajustes || !VIBE.ajustes.lerChave) { return ""; }
    return String(VIBE.ajustes.lerChave("OPENROUTER_GEN_API_KEY") || "")
      .replace(/^\s+|\s+$/g, "");
  }

  function erroLeigoGen(e) {
    var status = Number(e && e.status);
    var bruto = String((e && e.message) || e || "");
    if (status === 401 || /401|unauthor|invalid api key/i.test(bruto)) {
      return "A chave de geração de vídeo não funcionou. Abra Configurações e confira a chave OpenRouter — geração de vídeo.";
    }
    if (status === 402 || /insufficient credits|sem crédito/i.test(bruto)) {
      return "A OpenRouter está sem crédito para gerar este vídeo. Recarregue o saldo e tente de novo.";
    }
    if (status === 429 || /quota|rate limit|cota/i.test(bruto)) {
      return "A cota da OpenRouter foi atingida. Espere a liberação ou confira seu plano; não tentei cobrar de novo.";
    }
    if (VIBE.livre && VIBE.livre.erroLeigo) { return VIBE.livre.erroLeigo(e); }
    return bruto ? "Não deu: " + bruto.slice(0, 118) : "Não deu. Tente de novo.";
  }

  function emitir(tipo, dados) {
    var vivos = [], i, item;
    for (i = 0; i < assinantes.length; i += 1) {
      item = assinantes[i];
      if (item.host && item.host.isConnected === false) { continue; }
      vivos.push(item);
      try { item.fn({ tipo: tipo, dados: dados, estado: estado }); } catch (eAssinante) {}
    }
    assinantes = vivos;
  }

  function assinar(fn, host) {
    var item = { fn: fn, host: host || null };
    if (typeof fn !== "function") { return function () {}; }
    assinantes.push(item);
    return function () {
      var i = assinantes.indexOf(item);
      if (i >= 0) { assinantes.splice(i, 1); }
    };
  }

  function avisarErro(e) {
    var mensagem = erroLeigoGen(e);
    var cru = String((e && e.message) || e || ""), opcoes = null;
    if (/Nenhuma sequ\u00eancia ativa/i.test(cru)) {
      opcoes = { falha: { id: FALHA_SEM_SEQUENCIA, motivo: mensagem } };
    }
    if (mensagem && VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, "erro", opcoes); }
    emitir("erro", { mensagem: mensagem, erro: e });
    return mensagem;
  }

  function avisarOk(mensagem) {
    if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, "ok"); }
    emitir("aviso", { mensagem: mensagem, tipo: "ok" });
  }

  function falhaLeiga(e) {
    avisarErro(e);
    return Promise.reject(e);
  }

  function frameParaApi(caminho) {
    if (!env.isCEP) {
      return Promise.resolve("data:image/jpeg;base64,c2ltdWxhZG8=");
    }
    return new Promise(function (resolve, reject) {
      var Imagem = window.Image;
      var img;
      if (!Imagem || !window.document) {
        reject(new Error("Não consegui preparar o frame para envio."));
        return;
      }
      img = new Imagem();
      img.onload = function () {
        var fator = Math.min(1, LADO_MAX_FRAME_API / Math.max(img.width, img.height));
        var cv = window.document.createElement("canvas");
        cv.width = Math.round(img.width * fator);
        cv.height = Math.round(img.height * fator);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL("image/jpeg", 0.92));
      };
      img.onerror = function () { reject(new Error("Não consegui ler o frame " + caminho)); };
      img.src = urlArquivo(caminho);
    });
  }

  function mockPlano() {
    return {
      analysis: {
        take_a_motion: "forward movement toward the center",
        take_b_motion: "forward movement resolving on the stage",
        visual_bridge: "a dark doorway aligned with the stage screen",
        continuity_risks: ["crowded scene", "visible text"]
      },
      candidates: [
        {
          style: "match_move",
          family: "natural_wipe",
          title: "Directional match through a foreground guest",
          prompt: "Continuous one-take lateral tracking move to the right. The camera follows the existing motion, passes fully behind a foreground guest for a natural lens occlusion, then emerges at the same height and speed in the next space, decelerating smoothly and landing with the stage centered in the exact closing composition.",
          negative_prompt: "hard cut, warped faces, duplicated people, melted text",
          score: 82,
          reason: "The shared lateral direction hides the scene change inside a physical occlusion."
        },
        {
          style: "creative_travel",
          family: "through_object",
          title: "Doorway flight",
          prompt: "Continuous one-take flying-camera move. The camera accelerates toward the dark doorway, threads between foreground tables and passes completely through the opening as it fills the lens. It emerges inside the destination hall with uninterrupted forward momentum, skims above the center aisle, then eases to a precise stop with the stage matching the supplied closing composition.",
          negative_prompt: "hard cut, random transformation, unstable geometry, duplicated people",
          score: 91,
          reason: "The doorway provides a believable spatial bridge and a clean moment of full occlusion."
        },
        {
          style: "higgsfield_energy",
          family: "fpv_hyperlapse",
          title: "FPV hyperlapse rush",
          prompt: "Continuous one-take FPV hyperlapse. The camera launches down the central aisle, banking tightly around chairs while foreground guests streak past with strong parallax. It dives through the dark entrance at peak speed, bursts into the destination hall and races forward before braking sharply, resolving crystal-clear with the stage centered exactly in the final composition.",
          negative_prompt: "hard cut, camera reset, chaotic warping, duplicated people, melted text",
          score: 88,
          reason: "Strong depth and a centered destination support a fast forward journey."
        }
      ]
    };
  }

  function catalogoMock() {
    return {
      quando: Date.now(),
      video: [
        { id: "mock/veo-3.1-lite", name: "Veo 3.1 Lite (simulado)",
          supported_frame_images: ["first_frame", "last_frame"],
          supported_resolutions: ["720p", "1080p"], supported_durations: [4, 6],
          supported_aspect_ratios: ["16:9", "9:16"],
          allowed_passthrough_parameters: ["negativePrompt", "enhancePrompt"],
          pricing_skus: { duration_seconds_720p: "0.03", duration_seconds_1080p: "0.05" } },
        { id: "mock/img2vid", name: "Img2vid (simulado)",
          supported_frame_images: ["first_frame"], supported_resolutions: ["720p"],
          supported_durations: [4], supported_aspect_ratios: ["16:9", "9:16"],
          pricing_skus: { duration_seconds: "0.02" } }
      ],
      visao: [{ id: "mock/visao", name: "Visão (simulada)",
        pricing: { prompt: "0.0000001", completion: "0.0000002" } }]
    };
  }

  function criarClienteMock() {
    var consultas = {};
    return {
      listarModelosVideo: function () { return Promise.resolve(catalogoMock().video); },
      listarModelosVisao: function () { return Promise.resolve(catalogoMock().visao); },
      promptAutomatico: function () {
        var plano = VIBE.gen.prompt.normalizarPlano(VIBE.gen.mockPlano(), { modeloVideo: "mock/veo-3.1-lite" });
        var escolhido = VIBE.gen.prompt.selecionarCandidato(plano, "auto");
        return Promise.resolve({ plano: plano, candidatos: plano.candidates,
          escolhido: escolhido, prompt: escolhido.prompt,
          usage: { cost: 0.001, prompt_tokens: 1000, completion_tokens: 300 } });
      },
      criarVideo: function () {
        var id = "mock-video-" + Date.now(); consultas[id] = 0;
        return Promise.resolve({ id: id, status: "pending" });
      },
      consultarVideo: function (id) {
        consultas[id] = (consultas[id] || 0) + 1;
        return Promise.resolve(consultas[id] < 2 ? { id: id, status: "in_progress" } :
          { id: id, status: "completed", unsigned_urls: ["mock://video"], usage: { cost: 0.12 } });
      },
      baixarVideo: function (_url, destino) { return Promise.resolve(destino); }
    };
  }

  function montarCliente() {
    var key;
    if (!env.isCEP) { cliente = criarClienteMock(); chaveDoCliente = null; return cliente; }
    key = chaveApi();
    chaveDoCliente = key;
    if (!key || !https || !fs) { cliente = null; return null; }
    cliente = api.criarCliente({ apiKey: key, request: api.transportNode(https), fs: fs });
    return cliente;
  }

  // A chave de geração mora no .env e o editor a preenche com o painel JÁ
  // aberto — foi assim no caso vivo de 02/09. Montar o cliente uma única vez
  // dentro de `ativarProjeto` congelava a foto do boot: o .env passava a ter a
  // chave, a tela mostrava "conectada" (ela lê o arquivo a cada render) e toda
  // ação continuava respondendo "falta configurar a chave". Uma fonte de
  // verdade só: o cliente segue a chave que está no .env agora.
  function garantirCliente() {
    var anterior;
    if (!env.isCEP || remontandoCliente || !projetoAtivoId) { return cliente; }
    if (chaveApi() === chaveDoCliente) { return cliente; }
    anterior = cliente;
    remontandoCliente = true;
    try {
      montarCliente();
      if (cliente && cliente !== anterior) {
        // catálogo antigo é da chave antiga (ou de chave nenhuma): busca de novo
        cargaCatalogo = null;
        carregarCatalogo(true).then(function () {}, function () {});
      }
    } finally { remontandoCliente = false; }
    return cliente;
  }

  function carregarCatalogo(forcar, ctx) {
    var cache, clienteCatalogo, caminhosCatalogo;
    forcar = forcar === true;
    ctx = ctx || contextoProjeto();
    if (!contextoAindaAtivo(ctx) || !ctx.caminhos) { return Promise.resolve(catalogo); }
    clienteCatalogo = ctx.cliente;
    caminhosCatalogo = ctx.caminhos;
    cache = lerJson(caminhosCatalogo.cacheModelos);
    if (!forcar && estadoApi.cacheValido(cache, Date.now()) &&
        Date.now() - Number(cache.quando) < CACHE_MODELOS_TTL_MS) {
      exigirContextoAtivo(ctx);
      catalogo = cache;
      emitir("catalogo", catalogo);
      return Promise.resolve(catalogo);
    }
    if (cargaCatalogo) { return cargaCatalogo; }
    if (!clienteCatalogo) { return Promise.resolve(catalogo); }
    cargaCatalogo = Promise.all([clienteCatalogo.listarModelosVideo(), clienteCatalogo.listarModelosVisao()])
      .then(function (listas) {
        var visao = listas[1].filter(function (m) {
          return /gemini|gpt|claude|qwen|pixtral|llama|grok|nova|mock/i.test(String(m.id || ""));
        }).slice(0, 60).map(function (m) {
          return { id: m.id, name: m.name, pricing: m.pricing };
        });
        exigirContextoAtivo(ctx);
        catalogo = { quando: Date.now(), video: listas[0], visao: visao };
        gravarJson(caminhosCatalogo.cacheModelos, catalogo);
        cargaCatalogo = null;
        emitir("catalogo", catalogo);
        return catalogo;
      }, function (e) {
        if (contextoAindaAtivo(ctx)) { cargaCatalogo = null; }
        throw e;
      });
    return cargaCatalogo;
  }

  function modeloPorId(id) {
    var i;
    for (i = 0; i < catalogo.video.length; i += 1) {
      if (catalogo.video[i].id === id) { return catalogo.video[i]; }
    }
    return null;
  }

  function modeloVideoAtual() {
    var salvo = ajustes();
    return modeloPorId(estado.modeloVideo || salvo.modeloVideo) || null;
  }

  function preencherModelosVideo() {
    var exigidos = estadoApi.framesExigidos(estado);
    return catalogo.video.filter(function (modelo) {
      return estadoApi.suportaFrames(modelo, exigidos);
    });
  }

  function aspectoAtual() {
    var modelo = modeloVideoAtual();
    return prompt.derivarAspecto(infoSeq && infoSeq.largura, infoSeq && infoSeq.altura,
      modelo && modelo.supported_aspect_ratios || []);
  }

  function chaveContextoAtual() {
    var salvo = ajustes();
    if (!estado.slotIn || !estado.slotOut) { return null; }
    return [
      prompt.chaveDosFrames(estado.slotIn, estado.slotOut),
      estado.modeloVideo || salvo.modeloVideo,
      Number(estado.duracao || salvo.duracao) || 0,
      aspectoAtual() || ""
    ].join("|");
  }

  function revincularPrompt() {
    var texto = String(estado.prompt || ajustes().rascunho || "").replace(/^\s+|\s+$/g, "");
    var anterior = estado.promptMeta || {};
    if (!texto) { estado.promptMeta = null; return; }
    estado.prompt = texto;
    estado.promptMeta = copiar(anterior);
    estado.promptMeta.frameKey = estado.slotIn && estado.slotOut ?
      prompt.chaveDosFrames(estado.slotIn, estado.slotOut) : null;
    estado.promptMeta.contextKey = chaveContextoAtual();
    estado.promptMeta.origem = anterior.origem || "manual";
  }

  function hidratarAjustes() {
    var salvo = ajustes();
    estado.modeloVideo = salvo.modeloVideo || estado.modeloVideo;
    estado.modeloPrompt = salvo.modeloPrompt;
    estado.duracao = salvo.duracao;
    estado.resolucao = salvo.resolucao;
    estado.prompt = salvo.rascunho;
    revincularPrompt();
  }

  function conectarSequencia(ctx) {
    ctx = ctx || contextoProjeto();
    return ponte.evalJsx("genInfo", []).then(ponte.jsonDe).then(function (info) {
      exigirContextoAtivo(ctx);
      infoSeq = info;
      ctx.infoSeq = info;
      emitir("sequencia", infoSeq);
      return infoSeq;
    });
  }

  function framesAnalise() { return ajustes().framesPorLado; }

  function capturar(ticks, nomeBase, ctx) {
    var caminho;
    ctx = ctx || contextoProjeto();
    exigirContextoAtivo(ctx);
    contadorCaptura += 1;
    caminho = ctx.caminhos.frames + "/" + nomeBase + "-" + Date.now() + "-" + contadorCaptura + ".png";
    try { fsDisponivel().mkdirSync(ctx.caminhos.frames, { recursive: true }); } catch (ePasta) {}
    return ponte.evalJsx("genCapturar", [String(ticks), paraFS(caminho)])
      .then(ponte.jsonDe).then(function (resposta) {
        exigirContextoAtivo(ctx);
        return paraFS(resposta.arquivo || caminho);
      });
  }

  function capturarAmostras(ticksLista, nomeBase, ctx) {
    var arquivos = [];
    var sequencia = Promise.resolve();
    (ticksLista || []).forEach(function (ticks, indice) {
      sequencia = sequencia.then(function () {
        exigirContextoAtivo(ctx);
        return capturar(ticks, nomeBase + "-" + (indice + 1), ctx);
      }).then(function (arquivo) { arquivos.push(arquivo); });
    });
    return sequencia.then(function () { return arquivos; });
  }

  function iniciarCaptura() {
    if (capturaAtiva) { throw new Error("Já estou capturando os frames deste corte."); }
    capturaAtiva = true;
    emitir("captura", { ocupada: true });
  }

  function terminarCaptura(ctx) {
    if (ctx && !contextoAindaAtivo(ctx)) { return; }
    capturaAtiva = false;
    emitir("captura", { ocupada: false });
  }

  function pegarCorte() {
    var corte, ticksIn, ticksOut, amostrasIn;
    var ctx = contextoProjeto();
    if (!contextoAindaAtivo(ctx) || !ctx.caminhos) {
      return falhaLeiga(new Error("Estou carregando o projeto. Aguarde um instante e tente de novo."));
    }
    try { iniciarCaptura(); }
    catch (eOcupada) { return falhaLeiga(eOcupada); }
    return ponte.evalJsx("genPegarCorte", [String(framesAnalise())]).then(ponte.jsonDe)
      .then(function (resposta) {
        exigirContextoAtivo(ctx);
        corte = resposta;
        ticksIn = corte.clipA.amostras && corte.clipA.amostras.length ? corte.clipA.amostras : [corte.clipA.ticks];
        ticksOut = corte.clipB.amostras && corte.clipB.amostras.length ? corte.clipB.amostras : [corte.clipB.ticks];
        return capturarAmostras(ticksIn, "in", ctx);
      }).then(function (arquivosIn) {
        exigirContextoAtivo(ctx);
        amostrasIn = arquivosIn;
        return capturarAmostras(ticksOut, "out", ctx);
      }).then(function (amostrasOut) {
        exigirContextoAtivo(ctx);
        estado.slotIn = { png: amostrasIn[amostrasIn.length - 1], amostras: amostrasIn,
          amostraTicks: ticksIn, legenda: corte.clipA.nome, ticks: corte.clipA.ticks };
        estado.slotOut = { png: amostrasOut[0], amostras: amostrasOut,
          amostraTicks: ticksOut, legenda: corte.clipB.nome, ticks: corte.clipB.ticks };
        estado.corte = { corteTicks: corte.corteTicks, trackTopo: corte.trackTopo };
        revincularPrompt();
        emitir("estado", estado);
        terminarCaptura(ctx);
        return estado;
      }).then(null, function (e) {
        if (!contextoAindaAtivo(ctx)) { return Promise.reject(e); }
        terminarCaptura(ctx);
        return falhaLeiga(e);
      });
  }

  function pegarUm(qual) {
    var resposta, ticksLista;
    var ctx = contextoProjeto();
    if (!contextoAindaAtivo(ctx) || !ctx.caminhos) {
      return falhaLeiga(new Error("Estou carregando o projeto. Aguarde um instante e tente de novo."));
    }
    qual = qual === "out" ? "out" : "in";
    try { iniciarCaptura(); }
    catch (eOcupada) { return falhaLeiga(eOcupada); }
    return ponte.evalJsx("genPegarUm", [qual, String(framesAnalise())]).then(ponte.jsonDe)
      .then(function (r) {
        exigirContextoAtivo(ctx);
        resposta = r;
        ticksLista = r.amostras && r.amostras.length ? r.amostras : [r.ticks];
        return capturarAmostras(ticksLista, qual, ctx);
      }).then(function (amostras) {
        var png = qual === "in" ? amostras[amostras.length - 1] : amostras[0];
        var a, b;
        exigirContextoAtivo(ctx);
        estado[qual === "in" ? "slotIn" : "slotOut"] = {
          png: png, amostras: amostras, amostraTicks: ticksLista,
          legenda: resposta.nome, ticks: resposta.ticks, track: resposta.track
        };
        if (estado.slotIn && estado.slotOut) {
          a = parseFloat(estado.slotIn.ticks);
          b = parseFloat(estado.slotOut.ticks);
          estado.corte = { corteTicks: String((a + b) / 2),
            trackTopo: Math.max(estado.slotIn.track || 0, estado.slotOut.track || 0) };
        }
        revincularPrompt();
        emitir("estado", estado);
        terminarCaptura(ctx);
        return estado;
      }).then(null, function (e) {
        if (!contextoAindaAtivo(ctx)) { return Promise.reject(e); }
        terminarCaptura(ctx);
        return falhaLeiga(e);
      });
  }

  function limparSlot(qual) {
    if (qual === "in") { estado.slotIn = null; }
    else if (qual === "out") { estado.slotOut = null; }
    else { estado.slotIn = null; estado.slotOut = null; }
    estado.corte = null;
    revincularPrompt();
    emitir("estado", estado);
    return estado;
  }

  function modeloVisaoPorId(id) {
    var i;
    for (i = 0; i < catalogo.visao.length; i += 1) {
      if (catalogo.visao[i].id === id) { return catalogo.visao[i]; }
    }
    return null;
  }

  function promptAutomatico(opcoes) {
    var salvo = ajustes();
    var dados = opcoes || {};
    var ctx = contextoProjeto();
    var modelo = String(dados.modelo || salvo.modeloPrompt || "google/gemini-2.5-flash");
    var modeloVideo = String(dados.modeloVideo || estado.modeloVideo || salvo.modeloVideo || "");
    var duracao = Number(dados.duracao || estado.duracao || salvo.duracao);
    var contextoPedido = chaveContextoAtual();
    var preferencias, caminhosIn, caminhosOut, framesInB64;
    if (!contextoAindaAtivo(ctx) || !ctx.jobsStore) {
      return falhaLeiga(new Error("Estou carregando o projeto. Aguarde um instante e tente de novo."));
    }
    if (!ctx.cliente) { return falhaLeiga(new Error("Falta configurar a chave de geração de vídeo em Configurações.")); }
    if (!estado.slotIn || !estado.slotOut) {
      return falhaLeiga(new Error("Preencha IN e OUT antes de criar o prompt automático."));
    }
    preferencias = prompt.resumirFeedback(ctx.jobsStore.listar());
    caminhosIn = estado.slotIn.amostras && estado.slotIn.amostras.length ? estado.slotIn.amostras : [estado.slotIn.png];
    caminhosOut = estado.slotOut.amostras && estado.slotOut.amostras.length ? estado.slotOut.amostras : [estado.slotOut.png];
    emitir("prompt", { ocupada: true });
    return Promise.all(caminhosIn.map(frameParaApi)).then(function (frames) {
      exigirContextoAtivo(ctx);
      framesInB64 = frames;
      return Promise.all(caminhosOut.map(frameParaApi));
    }).then(function (framesOutB64) {
      exigirContextoAtivo(ctx);
      return ctx.cliente.promptAutomatico({ modelo: modelo, modeloVideo: modeloVideo,
        duracao: duracao, aspecto: aspectoAtual(), preferencias: preferencias.contexto,
        framesInB64: framesInB64, framesOutB64: framesOutB64 });
    }).then(function (r) {
      var escolhido, modeloCusto, usoReal, v, d;
      exigirContextoAtivo(ctx);
      if (contextoPedido !== chaveContextoAtual()) {
        throw new Error("Os frames ou o modelo mudaram durante a análise. Rode o prompt automático novamente.");
      }
      if (!r.prompt) { throw new Error("O modelo de visão devolveu uma resposta vazia. Tente outro modelo."); }
      estado.candidatosPrompt = r.candidatos || [];
      estado.promptAnalise = r.plano && r.plano.analysis || null;
      escolhido = prompt.selecionarComPreferencia(r.plano, preferencias.favorita);
      estado.prompt = escolhido.prompt;
      estado.promptMeta = {
        frameKey: prompt.chaveDosFrames(estado.slotIn, estado.slotOut),
        contextKey: chaveContextoAtual(), origem: "automatico", estilo: escolhido.style,
        familia: escolhido.family, negativePrompt: escolhido.negative_prompt || "",
        originalAuto: escolhido.prompt
      };
      modeloCusto = modeloVisaoPorId(modelo);
      usoReal = r.usage && r.usage.cost != null ? Number(r.usage.cost) : null;
      v = usoReal != null ? usoReal : estadoApi.estimarChatUsd(modeloCusto && modeloCusto.pricing, {
        tokensIn: r.usage && r.usage.prompt_tokens || 0,
        tokensOut: r.usage && r.usage.completion_tokens || 0
      });
      d = String(r.usage && r.usage.prompt_tokens || 0) + " tokens de entrada + " +
        String(r.usage && r.usage.completion_tokens || 0) + " de saída";
      try {
        if (window.VIBE && VIBE.custos && VIBE.custos.registrar) {
          VIBE.custos.registrar({ ferramenta: "prompt_automatico", modelo: modelo,
            unidade: "usd", valor: v, detalhe: d, estimado: usoReal == null });
        }
      } catch (eCustoPrompt) {}
      salvarAjustes({ modeloPrompt: modelo, rascunho: estado.prompt });
      emitir("prompt", { ocupada: false, resposta: r, custo: v });
      emitir("estado", estado);
      return { plano: r.plano, candidatos: estado.candidatosPrompt,
        escolhido: escolhido, prompt: estado.prompt, custo: v, estimado: usoReal == null };
    }).then(null, function (e) {
      if (!contextoAindaAtivo(ctx)) { return Promise.reject(e); }
      emitir("prompt", { ocupada: false });
      return falhaLeiga(e);
    });
  }

  function estimarGeracao(modelo, duracao, resolucao) {
    return modelo ? estadoApi.estimarVideoUsd(modelo.pricing_skus, {
      duracao: duracao, resolucao: resolucao,
      imagensInput: (estado.slotIn ? 1 : 0) + (estado.slotOut ? 1 : 0)
    }) : null;
  }

  function jobPorId(ref) {
    var id = typeof ref === "string" ? ref : ref && ref.id;
    var lista = jobsStore ? jobsStore.listar() : [];
    var i;
    if (!id) { return ref || jobAberto; }
    for (i = 0; i < lista.length; i += 1) {
      if (lista[i].id === id) { return lista[i]; }
    }
    return null;
  }

  function jobNoContexto(ctx, ref) {
    var id = typeof ref === "string" ? ref : ref && ref.id;
    var lista = ctx && ctx.jobsStore ? ctx.jobsStore.listar() : [];
    var i, atual;
    for (i = 0; i < lista.length; i += 1) {
      if (lista[i].id === id) { atual = lista[i]; break; }
    }
    return atual || null;
  }

  function jobContinuavel(ctx, ref) {
    var atual = jobNoContexto(ctx, ref);
    var terminais = { discarded: true, inserted: true, completed: true,
      erro: true, failed: true, canceled: true, cancelled: true, cancelado: true };
    return atual && !terminais[String(atual.status || "")] ? atual : null;
  }

  function fecharCustoJob(job, resposta, ctx, status, extras) {
    var atual = jobNoContexto(ctx, job.id) || job;
    var usoReal = resposta && resposta.usage && resposta.usage.cost != null ?
      Number(resposta.usage.cost) :
      (atual.custoReal != null ? Number(atual.custoReal) : null);
    var valor = usoReal != null ? usoReal :
      (isFinite(Number(atual.custo)) ? Number(atual.custo) : Number(job.custoEstimado));
    var patch = extras || {};
    patch.custo = valor;
    patch.custoReal = usoReal;
    patch.custoEstimadoUsado = usoReal == null;
    patch.custoRegistrado = atual.custoRegistrado === true;
    ctx.jobsStore.marcar(job.id, status, patch);
    if (atual.custoRegistrado || !isFinite(valor) || !window.VIBE ||
        !VIBE.custos || !VIBE.custos.registrar) {
      return Promise.resolve(jobNoContexto(ctx, job.id) || job);
    }
    var registro;
    try {
      registro = VIBE.custos.registrar({ ferramenta: "transicao_ia", modelo: job.modelo,
        unidade: "usd", valor: valor, detalhe: job.duracao + "s@" + job.resolucao,
        estimado: usoReal == null, referencia: job.id,
        projeto: String((ctx.infoSeq && ctx.infoSeq.projeto) || ctx.projectId || "?"),
        idempotencyKey: "transicao_ia:" + String(ctx.projectId || "") + ":" + job.id });
    } catch (eCustoVideo) { registro = false; }
    return Promise.resolve(registro).then(function (gravado) {
      var corrente = jobNoContexto(ctx, job.id);
      if (gravado === true && corrente) {
        ctx.jobsStore.marcar(job.id, corrente.status, { custoRegistrado: true });
      }
      return jobNoContexto(ctx, job.id) || job;
    }, function () { return jobNoContexto(ctx, job.id) || job; });
  }

  function reconciliarCustos(ctx) {
    var lista = ctx && ctx.jobsStore ? ctx.jobsStore.listar() : [];
    var promessas = [], i, job;
    for (i = 0; i < lista.length; i += 1) {
      job = lista[i];
      if ((job.status === "completed" || job.status === "discarded" ||
          job.status === "inserted") &&
          job.custoRegistrado !== true && isFinite(Number(job.custo))) {
        promessas.push(fecharCustoJob(job, null, ctx, job.status, {}));
      }
    }
    return Promise.all(promessas);
  }

  function candidatosDoJob() {
    return (estado.candidatosPrompt || []).map(function (c) {
      return { style: c.style, family: c.family, title: c.title, prompt: c.prompt,
        negative_prompt: c.negative_prompt, quality_score: c.quality_score, reason: c.reason };
    });
  }

  function gerar(opcoes) {
    var salvo = ajustes();
    var dados = opcoes || {};
    var ctx = contextoProjeto();
    var storeGeracao = ctx.jobsStore;
    var clienteGeracao = ctx.cliente;
    var estadoGeracao = ctx.estado;
    var modo = estadoApi.derivarModo(estado);
    var texto = String(dados.prompt != null ? dados.prompt : (estado.prompt || salvo.rascunho || ""))
      .replace(/^\s+|\s+$/g, "");
    var modeloId = String(dados.modelo || estado.modeloVideo || salvo.modeloVideo || "");
    var modelo = modeloPorId(modeloId);
    var duracao = Number(dados.duracao || estado.duracao || salvo.duracao);
    var resolucao = String(dados.resolucao || estado.resolucao || salvo.resolucao || "720p");
    var aspecto = aspectoAtual();
    var centro, meta, negativo, custoEstimado, job, pngInB64 = null;
    if (!contextoAindaAtivo(ctx) || !storeGeracao) {
      return falhaLeiga(new Error("Estou carregando o projeto. Aguarde um instante e tente de novo."));
    }
    if (!clienteGeracao) { return falhaLeiga(new Error("Falta configurar a chave de geração de vídeo em Configurações.")); }
    if (modo !== "transicao" && modo !== "img2vid") {
      return falhaLeiga(new Error("Defina pelo menos um frame IN ou OUT antes de gerar."));
    }
    if (!texto) { return falhaLeiga(new Error("Escreva um prompt antes de gerar a transição.")); }
    if (!modelo) { return falhaLeiga(new Error("Escolha um modelo de vídeo compatível com os frames preenchidos.")); }
    centro = estadoApi.centroInsercao({ corte: estado.corte, slotIn: estado.slotIn,
      slotOut: estado.slotOut, duracaoSeg: duracao,
      timebaseTicks: infoSeq ? parseFloat(infoSeq.timebase) : 0, ticksSeg: TICKS_SEG });
    if (!centro) { return falhaLeiga(new Error("Não sei onde fica o corte. Capture os frames de novo.")); }
    estado.prompt = texto;
    estado.modeloVideo = modeloId;
    estado.duracao = duracao;
    estado.resolucao = resolucao;
    revincularPrompt();
    meta = estado.promptMeta || {};
    negativo = meta.negativePrompt || "hard cut, camera reset, warped faces, duplicated people, unstable geometry, melted text";
    custoEstimado = estimarGeracao(modelo, duracao, resolucao);
    job = {
      id: storeGeracao.novoId(), orId: null, status: "pending", createdAt: Date.now(),
      projectId: ctx.projectId,
      sequenceID: ctx.infoSeq && ctx.infoSeq.sequenceID || "",
      modo: modo, modelo: modeloId, prompt: texto, negativePrompt: negativo,
      duracao: duracao, resolucao: resolucao, aspecto: aspecto,
      custoEstimado: custoEstimado, corteTicks: centro.corteTicks, trackTopo: centro.trackTopo,
      pngIn: estado.slotIn ? estado.slotIn.png : null,
      pngOut: estado.slotOut ? estado.slotOut.png : null,
      legendaIn: estado.slotIn ? estado.slotIn.legenda || "" : "",
      legendaOut: estado.slotOut ? estado.slotOut.legenda || "" : "",
      ticksIn: estado.slotIn ? estado.slotIn.ticks : null,
      ticksOut: estado.slotOut ? estado.slotOut.ticks : null,
      amostrasIn: estado.slotIn ? (estado.slotIn.amostras || [estado.slotIn.png]) : [],
      amostrasOut: estado.slotOut ? (estado.slotOut.amostras || [estado.slotOut.png]) : [],
      amostraTicksIn: estado.slotIn ? (estado.slotIn.amostraTicks || [estado.slotIn.ticks]) : [],
      amostraTicksOut: estado.slotOut ? (estado.slotOut.amostraTicks || [estado.slotOut.ticks]) : [],
      promptFrameKey: meta.frameKey || null, promptContextKey: meta.contextKey || null,
      promptOrigem: meta.origem || "manual", promptEstilo: meta.estilo || "manual",
      promptFamilia: meta.familia || null, promptAutoOriginal: meta.originalAuto || null,
      promptEditado: !!(meta.originalAuto && texto !== meta.originalAuto),
      promptCandidates: candidatosDoJob(), promptAnalysis: estado.promptAnalise || null
    };
    storeGeracao.upsert(job);
    salvarAjustes({ modeloVideo: modeloId, duracao: duracao,
      resolucao: resolucao, rascunho: texto });
    emitir("geracao", { ocupada: true, job: job });
    return Promise.resolve().then(function () {
      exigirContextoAtivo(ctx);
      return estadoGeracao.slotIn ? frameParaApi(estadoGeracao.slotIn.png) : null;
    }).then(function (frameIn) {
      exigirContextoAtivo(ctx);
      pngInB64 = frameIn;
      return estadoGeracao.slotOut ? frameParaApi(estadoGeracao.slotOut.png) : null;
    }).then(function (pngOutB64) {
      exigirContextoAtivo(ctx);
      return clienteGeracao.criarVideo({ modelo: modeloId, prompt: texto,
        negativePrompt: negativo, duracao: duracao, resolucao: resolucao,
        aspecto: aspecto, modeloMeta: modelo,
        pngInB64: pngInB64, pngOutB64: pngOutB64 });
    }).then(function (r) {
      exigirContextoAtivo(ctx);
      if (!r || r.status === "failed" || r.status === "erro") {
        var motivo = r && r.error && r.error.message || r && r.error || "o provedor não deu detalhe";
        storeGeracao.marcar(job.id, "erro", { erro: String(motivo) });
        throw new Error(String(motivo));
      }
      job.orId = r.id;
      job.status = r.status || "pending";
      storeGeracao.upsert(job);
      emitir("geracao", { ocupada: false, job: job });
      pollJob(job, ctx);
      return job;
    }).then(null, function (e) {
      if (!contextoAindaAtivo(ctx)) { return Promise.reject(e); }
      storeGeracao.marcar(job.id, "erro", { erro: String((e && e.message) || e) });
      emitir("geracao", { ocupada: false, job: job });
      return falhaLeiga(e);
    });
  }

  function terminalDeCobranca(e) {
    var status = Number(e && e.status);
    var texto = String((e && e.message) || e || "");
    return status === 401 || status === 402 || status === 429 ||
      /401|402|429|unauthor|invalid api key|insufficient credits|rate limit|quota|cota/i.test(texto);
  }

  function concluirJob(job, resposta, ctx) {
    var url = resposta.unsigned_urls && resposta.unsigned_urls[0] ||
      "https://openrouter.ai/api/v1/videos/" + job.orId + "/content";
    var mp4, atualInicial;
    ctx = ctx || contextoProjeto();
    exigirContextoAtivo(ctx);
    atualInicial = jobNoContexto(ctx, job.id);
    if (!atualInicial) {
      delete pollAtivos[job.id];
      return Promise.resolve(jobPorId(job.id) || job);
    }
    if (!jobContinuavel(ctx, job.id)) {
      if (atualInicial.status === "discarded") {
        return fecharCustoJob(job, resposta, ctx, "discarded", {}).then(function (atual) {
          delete pollAtivos[job.id];
          return atual;
        });
      }
      delete pollAtivos[job.id];
      return Promise.resolve(jobPorId(job.id) || job);
    }
    mp4 = ctx.caminhos.geracoes + "/" + job.id + ".mp4";
    return ctx.cliente.baixarVideo(url, mp4).then(function () {
      var atual;
      exigirContextoAtivo(ctx);
      atual = jobNoContexto(ctx, job.id);
      if (!jobContinuavel(ctx, job.id)) {
        if (atual && atual.status === "discarded") {
          return fecharCustoJob(job, resposta, ctx, "discarded", {}).then(function (descartado) {
            delete pollAtivos[job.id];
            return descartado;
          });
        }
        delete pollAtivos[job.id];
        return jobPorId(job.id) || job;
      }
      return fecharCustoJob(job, resposta, ctx, "completed", { mp4: mp4 })
        .then(function (concluido) {
          delete pollAtivos[job.id];
          emitir("job", concluido);
          emitir("concluido", concluido);
          return concluido;
        });
    });
  }

  function pollJob(job, ctx) {
    var esperaInicial = env.isCEP ? 15000 : 15;
    var esperaNormal = env.isCEP ? 20000 : 20;
    var esperaRede = env.isCEP ? 30000 : 30;
    ctx = ctx || contextoProjeto();
    function agendar(ms) {
      if (!contextoAindaAtivo(ctx)) { return; }
      if (!jobContinuavel(ctx, job.id)) { delete pollAtivos[job.id]; return; }
      pollAtivos[job.id] = setTimeout(tique, ms);
    }
    function falharTerminal(motivo, erroOriginal) {
      if (!contextoAindaAtivo(ctx)) { return; }
      if (!jobContinuavel(ctx, job.id)) { delete pollAtivos[job.id]; return; }
      ctx.jobsStore.marcar(job.id, "erro", { erro: String(motivo || "o provedor não deu detalhe") });
      delete pollAtivos[job.id];
      emitir("job", jobPorId(job.id));
      avisarErro(erroOriginal || new Error(String(motivo)));
    }
    function tique() {
      if (!contextoAindaAtivo(ctx)) { return; }
      if (!ctx.cliente || !job.orId) { delete pollAtivos[job.id]; return; }
      ctx.cliente.consultarVideo(job.orId).then(function (r) {
        var motivo, atual;
        if (!contextoAindaAtivo(ctx)) { return; }
        atual = jobNoContexto(ctx, job.id);
        if (!atual) { delete pollAtivos[job.id]; return; }
        if (r.status === "completed") {
          concluirJob(job, r, ctx).then(function () {}, function (eDownload) {
            if (!contextoAindaAtivo(ctx)) { return; }
            if (terminalDeCobranca(eDownload)) { falharTerminal(eDownload.message, eDownload); }
            else { agendar(esperaRede); }
          });
          return;
        }
        if (!jobContinuavel(ctx, job.id)) { delete pollAtivos[job.id]; return; }
        if (r.status === "failed" || r.status === "erro") {
          motivo = r.error && r.error.message || r.error || "o provedor não deu detalhe";
          falharTerminal(motivo, new Error(String(motivo)));
          return;
        }
        if (r.status === "in_progress") {
          job.status = "in_progress";
          ctx.jobsStore.marcar(job.id, "in_progress");
          emitir("job", jobPorId(job.id));
        }
        agendar(esperaNormal);
      }, function (e) {
        if (!contextoAindaAtivo(ctx)) { return; }
        if (!jobContinuavel(ctx, job.id)) { delete pollAtivos[job.id]; return; }
        if (terminalDeCobranca(e)) { falharTerminal(e.message, e); }
        else { agendar(esperaRede); }
      });
    }
    if (!job || !job.id || !contextoAindaAtivo(ctx) || pollAtivos[job.id]) { return; }
    pollAtivos[job.id] = true;
    agendar(esperaInicial);
  }

  function inserir(ref) {
    var job = jobPorId(ref);
    var ctx = contextoProjeto();
    if (job && job.status === "discarded") {
      return falhaLeiga(new Error("Essa geração foi descartada e não pode ser inserida."));
    }
    if (!job || !job.mp4) { return falhaLeiga(new Error("Essa geração ainda não está pronta para inserir.")); }
    if (!contextoAindaAtivo(ctx) || !ctx.jobsStore) {
      return falhaLeiga(new Error("Estou carregando o projeto. Aguarde um instante e tente de novo."));
    }
    if (!job.projectId || !job.sequenceID) {
      return falhaLeiga(new Error("Essa geração antiga não guarda a sequência de origem. Gere novamente antes de inserir."));
    }
    jobAberto = job;
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.capturar) {
      return falhaLeiga(new Error("Não consegui fotografar a sequência ativa antes de inserir."));
    }
    return VIBE.sequenceContext.capturar("Inserir Transicao IA").then(function (foto) {
      exigirContextoAtivo(ctx);
      if (String(foto.projectId || "") !== String(job.projectId)) {
        throw new Error("O projeto ativo não é o projeto desta geração. Nada foi inserido.");
      }
      if (String(foto.sequenceID || "") !== String(job.sequenceID)) {
        throw new Error("A sequência ativa mudou desde a geração. Volte para a sequência original e tente de novo.");
      }
      return ponte.evalJsx("genInserir", [paraFS(job.mp4), String(job.corteTicks),
        Number(job.duracao), Number(job.trackTopo || 0), String(foto.sequenceID)]);
    }).then(ponte.jsonDe)
      .then(function (r) {
        var onde;
        exigirContextoAtivo(ctx);
        ctx.jobsStore.marcar(job.id, "inserted");
        jobAberto = jobPorId(job.id);
        onde = job.pngIn && job.pngOut ? "centrada no corte" :
          (job.pngIn ? "depois do frame IN" : "terminando no frame OUT");
        avisarOk("Transição inserida na V" + (Number(r.track) + 1) + ", " + onde + ". Ctrl+Z desfaz.");
        emitir("job", jobAberto);
        return r;
      }).then(null, function (e) {
        if (!contextoAindaAtivo(ctx)) { return Promise.reject(e); }
        return falhaLeiga(e);
      });
  }

  function carregarJobNoEditor(ref) {
    var job = jobPorId(ref);
    var amostrasIn, amostrasOut, ticksIn, ticksOut;
    if (!job) { throw new Error("Não achei essa geração no histórico."); }
    if (job.status === "discarded") {
      throw new Error("Essa geração foi descartada e não pode ser reaberta.");
    }
    amostrasIn = job.amostrasIn && job.amostrasIn.length ? job.amostrasIn : [job.pngIn];
    amostrasOut = job.amostrasOut && job.amostrasOut.length ? job.amostrasOut : [job.pngOut];
    ticksIn = job.amostraTicksIn && job.amostraTicksIn.length ? job.amostraTicksIn : [job.ticksIn || ""];
    ticksOut = job.amostraTicksOut && job.amostraTicksOut.length ? job.amostraTicksOut : [job.ticksOut || ""];
    estado.slotIn = job.pngIn ? { png: job.pngIn, amostras: amostrasIn,
      amostraTicks: ticksIn, ticks: job.ticksIn || ticksIn[ticksIn.length - 1],
      legenda: job.legendaIn || "geração anterior", track: job.trackTopo || 0 } : null;
    estado.slotOut = job.pngOut ? { png: job.pngOut, amostras: amostrasOut,
      amostraTicks: ticksOut, ticks: job.ticksOut || ticksOut[0],
      legenda: job.legendaOut || "geração anterior", track: job.trackTopo || 0 } : null;
    estado.corte = { corteTicks: job.corteTicks, trackTopo: job.trackTopo };
    estado.modeloVideo = job.modelo;
    estado.duracao = job.duracao;
    estado.resolucao = job.resolucao;
    estado.candidatosPrompt = job.promptCandidates || [];
    estado.promptAnalise = job.promptAnalysis || null;
    estado.prompt = job.prompt || "";
    estado.promptMeta = {
      frameKey: estado.slotIn && estado.slotOut ? prompt.chaveDosFrames(estado.slotIn, estado.slotOut) : null,
      contextKey: chaveContextoAtual(), origem: job.promptOrigem || "historico",
      estilo: job.promptEstilo || "manual", familia: job.promptFamilia || null,
      negativePrompt: job.negativePrompt || "", originalAuto: job.promptAutoOriginal || null
    };
    jobAberto = job;
    salvarAjustes({ modeloVideo: job.modelo, duracao: job.duracao,
      resolucao: job.resolucao, rascunho: estado.prompt });
    emitir("estado", estado);
    return job;
  }

  function reabrir(ref) {
    try { return Promise.resolve(carregarJobNoEditor(ref)); }
    catch (e) { return falhaLeiga(e); }
  }

  function regenerarJob(ref) {
    try { carregarJobNoEditor(ref || jobAberto); }
    catch (e) { return falhaLeiga(e); }
    return gerar();
  }

  function registrarFeedback(ref, valor) {
    var job;
    if (valor === undefined && (ref === "gostei" || ref === "nao_gostei")) {
      valor = ref; ref = jobAberto;
    }
    job = jobPorId(ref || jobAberto);
    if (!job) { return Promise.resolve(null); }
    if (valor !== "gostei" && valor !== "nao_gostei") { return falhaLeiga(new Error("Feedback inválido.")); }
    jobsStore.marcar(job.id, job.status, { feedback: valor, feedbackAt: Date.now() });
    jobAberto = jobPorId(job.id);
    emitir("job", jobAberto);
    return Promise.resolve(jobAberto);
  }

  function descartar(ref) {
    var job = jobPorId(ref || jobAberto);
    if (!job) { return Promise.resolve(null); }
    if (pollAtivos[job.id] && pollAtivos[job.id] !== true) {
      clearTimeout(pollAtivos[job.id]);
    }
    delete pollAtivos[job.id];
    jobsStore.marcar(job.id, "discarded");
    if (jobAberto && jobAberto.id === job.id) { jobAberto = null; }
    emitir("job", jobPorId(job.id));
    return Promise.resolve(jobPorId(job.id));
  }

  function projetoInformadoAindaAtivo(info) {
    var atual;
    try { atual = ponte.projetoAtual ? ponte.projetoAtual() : null; }
    catch (eAtual) { atual = null; }
    return !(info && info.id && atual && atual.id && String(info.id) !== String(atual.id));
  }

  function ativarProjeto(info, pasta) {
    var id = String(info && info.id || (!env.isCEP ? pasta : "") || "");
    if (!pasta || !id) { throw new Error("Salve o projeto antes de usar a Transição IA."); }
    if (projetoAtivoId === id && jobsStore && caminhos) { return contextoProjeto(); }
    limparProjetoAtivo(true);
    projetoAtivoId = id;
    caminhos = estadoApi.caminhos(pasta, cfg.TMP);
    caminhos.cacheModelos = caminhos.cacheModelos ||
      paraFS(cfg.TMP).replace(/\/+$/, "") + "/" + CACHE_MODELOS_ARQUIVO;
    jobsStore = estadoApi.criarStore(caminhos.raiz, fsDisponivel());
    hidratarAjustes();
    montarCliente();
    return contextoProjeto();
  }

  function iniciar() {
    var ctxInicio = null;
    var promessa;
    if (inicioPromessa) { return inicioPromessa; }
    promessa = Promise.resolve().then(function () {
      return ponte.projetoInfo();
    }).then(function (info) {
      var pasta = VIBE.ponte.pastaTrabalho();
      if (!projetoInformadoAindaAtivo(info)) { throw erroProjetoMudou(); }
      ctxInicio = ativarProjeto(info, pasta);
      return conectarSequencia(ctxInicio);
    }).then(function () {
      exigirContextoAtivo(ctxInicio);
      return carregarCatalogo(false, ctxInicio);
    }).then(function () {
      var disponiveis = preencherModelosVideo();
      var salvo = ajustes();
      exigirContextoAtivo(ctxInicio);
      if (!estado.modeloVideo || !modeloPorId(estado.modeloVideo)) {
        estado.modeloVideo = modeloPorId(salvo.modeloVideo) ? salvo.modeloVideo :
          (disponiveis[0] ? disponiveis[0].id : "");
      }
      ctxInicio.jobsStore.pendentes().forEach(function (job) { pollJob(job, ctxInicio); });
      return reconciliarCustos(ctxInicio).then(function () {
        emitir("pronto", { catalogo: catalogo, estado: estado });
        inicioPromessa = promessa;
        return VIBE.gen.runtime;
      });
    }).then(null, function (e) {
      if (inicioPromessa === promessa) { inicioPromessa = null; }
      if (ctxInicio && !contextoAindaAtivo(ctxInicio)) { throw e; }
      if (/projeto mudou enquanto/i.test(String((e && e.message) || e))) { throw e; }
      avisarErro(e);
      throw e;
    });
    inicioPromessa = promessa;
    return promessa;
  }

  // ---- porta visual -------------------------------------------------------
  function h(tag, classe, texto) {
    var elemento = VIBE.ui.h(tag, classe);
    if (texto != null) { elemento.textContent = String(texto); }
    return elemento;
  }

  function botao(classe, texto, acao) {
    var elemento = h("button", classe, texto);
    elemento.type = "button";
    if (acao) { elemento.addEventListener("click", acao); }
    return elemento;
  }

  function limparElemento(elemento) {
    while (elemento && elemento.firstChild) { elemento.removeChild(elemento.firstChild); }
  }

  function injetarCss() {
    var style;
    if (!window.document || document.getElementById("gen-css")) { return; }
    style = document.createElement("style");
    style.id = "gen-css";
    style.textContent = [
      ".gen-root{display:flex;flex-direction:column;gap:10px;padding-bottom:16px}",
      ".gen-root>*{flex-shrink:0}",
      ".gen-tool-head .gen-voltar{width:auto;flex:none;padding:6px 9px}.gen-tool-head .gen-tool-titulo{min-width:0;margin:0;color:var(--txt-tit);font-size:13px;line-height:1.25}",
      ".gen-sec{border:1px solid var(--linha2);border-radius:10px;background:#18181b;overflow:hidden}",
      ".gen-sec.origem{border-color:rgba(219,39,119,.35);background:rgba(219,39,119,.07)}",
      ".gen-sec-head{width:100%;display:flex;align-items:center;gap:7px;padding:9px 10px;border:0;background:transparent;color:var(--txt-tit);font:inherit;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;text-align:left;cursor:pointer}",
      ".gen-sec-head:hover{background:rgba(255,255,255,.035)}",
      ".gen-sec-seta{color:var(--cor-ia2);width:12px}.gen-sec-corpo{padding:0 10px 10px}.gen-sec.fechada .gen-sec-corpo{display:none}",
      ".gen-slots{display:grid;grid-template-columns:minmax(0,1fr) 18px minmax(0,1fr);gap:7px;align-items:center}",
      ".gen-slot{position:relative;aspect-ratio:16/9;border:1px dashed #555;border-radius:7px;background:#101013;overflow:hidden;color:var(--mut);font-size:10px}",
      ".gen-slot.cheio{border-style:solid;border-color:rgba(0,229,176,.5)}.gen-slot img{width:100%;height:100%;object-fit:contain;display:block}.gen-slot-vazio{height:100%;display:flex;align-items:center;justify-content:center}.gen-slot-leg{position:absolute;left:4px;right:4px;bottom:3px;padding:2px 4px;border-radius:4px;background:rgba(0,0,0,.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".gen-slot-limpar{position:absolute;right:4px;top:4px;z-index:2;width:auto!important;padding:2px 5px!important;font-size:8.5px!important}",
      ".gen-seta{text-align:center;color:var(--cor-ia2)}.gen-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}.gen-row .btn{width:auto;flex:none}",
      ".gen-chip,.gen-beta{display:inline-flex;align-items:center;padding:3px 9px;border:1px solid rgba(219,39,119,.45);border-radius:14px;background:rgba(219,39,119,.08);color:var(--cor-ia2);font-size:10px}.gen-beta{font-weight:700;text-transform:uppercase;letter-spacing:.06em}",
      ".gen-textarea{box-sizing:border-box;width:100%;min-height:72px;max-height:240px;resize:vertical;background:#101013;border:1px solid var(--linha2);border-radius:7px;color:var(--txt);padding:7px;font:11px/1.45 var(--fonte)}",
      ".gen-candidatos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:7px}.gen-candidato{min-width:0;padding:6px;border:1px solid var(--linha2);border-radius:7px;background:#101013;color:var(--mut2);font:inherit;font-size:9.5px;cursor:pointer;text-align:left}.gen-candidato.on{border-color:var(--cor-ia2);color:var(--cor-ia2);background:rgba(219,39,119,.1)}.gen-candidato b,.gen-candidato small{display:block;overflow:hidden;text-overflow:ellipsis}.gen-candidato small{margin-top:3px;color:var(--mut)}",
      ".gen-params{display:grid;grid-template-columns:minmax(0,2fr) minmax(64px,1fr) minmax(70px,1fr);gap:6px}.gen-params select,.gen-prompt-modelo,.gen-frames{min-width:0;background:#101013;border:1px solid var(--linha2);border-radius:7px;color:var(--txt);padding:6px;font:inherit;font-size:10.5px}",
      ".gen-custo{margin:7px 0;color:#FFD700;text-align:right;font-family:var(--mono);font-size:10.5px}.gen-gerar{width:100%}.gen-aviso{display:flex;align-items:center;gap:7px;margin:7px 0;padding:8px;border:1px solid rgba(255,215,0,.3);border-radius:7px;background:rgba(255,215,0,.06);color:var(--cor-gld2);font-size:10.5px}.gen-aviso .btn{width:auto;flex:none}",
      ".gen-analise{margin-top:6px;color:var(--mut);font-size:9.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".gen-historico{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.gen-job{position:relative;min-width:0;border:1px solid var(--linha2);border-radius:7px;background:#101013;overflow:hidden}.gen-job.descartada{opacity:.45}.gen-job.descartada .gen-job-main{cursor:default}.gen-job.falhou{border-color:rgba(210,70,70,.55)}.gen-job-main{width:100%;border:0;background:transparent;color:var(--txt);padding:0;text-align:left;cursor:pointer}.gen-job-thumb{aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;background:#0b0b0d}.gen-job-thumb img{width:100%;height:100%;object-fit:contain}.gen-job-info,.gen-job-estado{padding:5px;font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gen-job-estado{padding-top:0;color:var(--mut)}.gen-job-acoes{display:flex;gap:3px;padding:0 5px 5px;flex-wrap:wrap}.gen-job-acoes .btn{width:auto;min-width:0;padding:3px 5px;font-size:8.5px}.gen-job-acoes .on{border-color:var(--cor-ia2);color:var(--cor-ia2)}.gen-vazio{padding:10px;border:1px dashed var(--linha2);border-radius:7px;color:var(--mut);font-size:10px;text-align:center}",
      ".gen-overlay{position:fixed;inset:0;z-index:9200;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(0,0,0,.78)}.gen-overlay-card{width:min(520px,96vw);max-height:92vh;overflow:auto;border:1px solid rgba(219,39,119,.5);border-radius:11px;background:#111114;padding:10px;box-shadow:0 20px 60px #000}.gen-player{width:100%;max-height:56vh;object-fit:contain;background:#000;border-radius:7px}.gen-mock-player{aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#17101a,#10151b);color:var(--mut2);border-radius:7px}.gen-overlay-info{margin-top:7px;color:var(--mut2);font-size:10px}.gen-overlay-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.gen-overlay-acoes .btn{width:auto;flex:1 1 auto}.gen-busy{opacity:.55;pointer-events:none}",
      "@media(max-width:520px){.gen-slots{grid-template-columns:1fr}.gen-seta{transform:rotate(90deg)}.gen-candidatos,.gen-historico{grid-template-columns:1fr 1fr}.gen-params{grid-template-columns:1fr}.gen-overlay-acoes .btn{flex-basis:45%}}",
      "@media(max-width:240px){.gen-tool-head{flex-direction:column;align-items:flex-start}.gen-tool-head .gen-voltar{margin-top:0}.gen-tool-head .gen-tool-titulo{font-size:12px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function secao(id, titulo, classe) {
    var cfgGen = runtime.ajustes();
    var abertas = cfgGen.secoes || {};
    var aberta = abertas[id] !== false;
    var box = h("section", "gen-sec " + (classe || "") + (aberta ? "" : " fechada"));
    var head = h("button", "gen-sec-head");
    head.type = "button";
    var seta = h("span", "gen-sec-seta", aberta ? "▾" : "▸");
    head.appendChild(seta);
    head.appendChild(h("span", null, titulo));
    var corpo = h("div", "gen-sec-corpo");
    head.addEventListener("click", function () {
      var atuais, novas, k;
      aberta = !aberta;
      box.classList.toggle("fechada", !aberta);
      seta.textContent = aberta ? "▾" : "▸";
      atuais = runtime.ajustes().secoes || {};
      novas = {};
      for (k in atuais) { if (atuais.hasOwnProperty(k)) { novas[k] = atuais[k]; } }
      novas[id] = aberta;
      runtime.salvarAjustes({ secoes: novas });
    });
    box.appendChild(head);
    box.appendChild(corpo);
    return { el: box, corpo: corpo };
  }

  function criarSelect(classe, titulo) {
    var elemento = h("select", classe);
    elemento.setAttribute("aria-label", titulo);
    return elemento;
  }

  function preencherSelect(elemento, valores, selecionado, rotulo) {
    var antes = String(elemento.value || "");
    var alvo = String(selecionado || antes || "");
    limparElemento(elemento);
    (valores || []).forEach(function (valor) {
      var op = document.createElement("option");
      op.value = String(valor);
      op.textContent = rotulo ? rotulo(valor) : String(valor);
      elemento.appendChild(op);
    });
    if (alvo) { elemento.value = alvo; }
    if (!elemento.value && elemento.options.length) { elemento.selectedIndex = 0; }
  }

  function ajustarAlturaPrompt() {
    if (!portaAtual || !portaAtual.prompt) { return; }
    portaAtual.prompt.style.height = "auto";
    portaAtual.prompt.style.height = Math.min(portaAtual.prompt.scrollHeight + 2, 240) + "px";
  }

  function definirTextoPrompt(texto) {
    var atual;
    if (!portaAtual) { return; }
    atual = runtime.estado();
    atual.prompt = String(texto || "");
    portaAtual.prompt.value = atual.prompt;
    runtime.salvarAjustes({ rascunho: atual.prompt });
    ajustarAlturaPrompt();
  }

  function salvarRascunhoDepois() {
    var ctx = contextoProjeto();
    clearTimeout(rascunhoTimer);
    rascunhoTimer = setTimeout(function () {
      if (!contextoAindaAtivo(ctx)) { return; }
      if (!portaAtual || portaAtual.root.isConnected === false) { return; }
      runtime.salvarAjustes({ rascunho: runtime.estado().prompt || "" });
    }, 350);
  }

  function aoDigitarPrompt() {
    var atual = runtime.estado();
    var anterior = atual.promptMeta || {};
    atual.prompt = portaAtual.prompt.value;
    atual.promptMeta = atual.prompt.replace(/^\s+|\s+$/g, "") ? copiar(anterior) : null;
    if (atual.promptMeta) {
      atual.promptMeta.origem = anterior.originalAuto ? "automatico_editado" : "manual";
    }
    ajustarAlturaPrompt();
    salvarRascunhoDepois();
    renderCandidatos();
    atualizarGerar();
  }

  function aoMudarModeloVideo() {
    var atual = runtime.estado();
    atual.modeloVideo = portaAtual.modeloVideo.value;
    runtime.salvarAjustes({ modeloVideo: atual.modeloVideo });
    preencherParametrosModelo();
    render();
  }

  function aoMudarDuracao() {
    var atual = runtime.estado();
    atual.duracao = Number(portaAtual.duracao.value);
    runtime.salvarAjustes({ duracao: atual.duracao });
    render();
  }

  function aoMudarResolucao() {
    var atual = runtime.estado();
    atual.resolucao = portaAtual.resolucao.value;
    runtime.salvarAjustes({ resolucao: atual.resolucao });
    render();
  }

  function aoMudarFrames() {
    runtime.salvarAjustes({ framesPorLado: Number(portaAtual.frames.value) });
    render();
  }

  function travarCaptura(travar) {
    if (!portaAtual) { return; }
    portaAtual.btnCorte.disabled = !!travar;
    portaAtual.btnIn.disabled = !!travar;
    portaAtual.btnOut.disabled = !!travar;
    portaAtual.btnCorte.textContent = travar ? "Capturando frames..." : "Pegar corte selecionado";
  }

  function travarGeracao(travar) {
    if (!portaAtual) { return; }
    portaAtual.gerando = !!travar;
    portaAtual.btnGerar.textContent = travar ? "Enviando pedido..." : "Gerar transição";
    atualizarGerar();
  }

  function travarPrompt(travar) {
    if (!portaAtual) { return; }
    portaAtual.btnAuto.disabled = !!travar;
    portaAtual.btnAuto.textContent = travar ? "Analisando frames..." : "Prompt automático";
  }

  function renderSlot(elemento, dado, rotulo) {
    var img, legenda, limpar;
    limparElemento(elemento);
    elemento.classList.toggle("cheio", !!dado);
    if (!dado) {
      elemento.appendChild(h("div", "gen-slot-vazio", "Frame " + rotulo));
      return;
    }
    if (env.isCEP && dado.png) {
      img = document.createElement("img");
      img.alt = "Frame " + rotulo;
      img.src = urlArquivo(dado.png) + "?t=" + Date.now();
      elemento.appendChild(img);
    } else {
      elemento.appendChild(h("div", "gen-slot-vazio", rotulo + " capturado"));
    }
    legenda = rotulo + " — " + String(dado.legenda || "frame capturado");
    elemento.appendChild(h("div", "gen-slot-leg", legenda));
    limpar = botao("btn sec gen-slot-limpar", "Limpar " + rotulo, function (evento) {
      evento.stopPropagation();
      runtime.limparSlot(rotulo === "IN" ? "in" : "out");
      render();
    });
    elemento.appendChild(limpar);
  }

  function rotuloCandidato(candidato) {
    return prompt.ROTULOS_ESTILO && prompt.ROTULOS_ESTILO[candidato.style] ||
      candidato.title || candidato.style || "alternativa";
  }

  function escolherPrompt(candidato) {
    var atual = runtime.estado();
    atual.prompt = candidato.prompt || "";
    atual.promptMeta = {
      origem: "automatico",
      estilo: candidato.style,
      familia: candidato.family,
      negativePrompt: candidato.negative_prompt || "",
      originalAuto: candidato.prompt || ""
    };
    definirTextoPrompt(atual.prompt);
    render();
  }

  function renderCandidatos() {
    var atual, candidatos;
    if (!portaAtual) { return; }
    atual = runtime.estado();
    candidatos = atual.candidatosPrompt || [];
    limparElemento(portaAtual.candidatos);
    candidatos.slice(0, 3).forEach(function (candidato) {
      var selecionado = atual.promptMeta && atual.promptMeta.estilo === candidato.style;
      var b = botao("gen-candidato" + (selecionado ? " on" : ""), null, function () {
        escolherPrompt(candidato);
      });
      b.title = String(candidato.reason || candidato.prompt || "");
      b.appendChild(h("b", null, rotuloCandidato(candidato)));
      b.appendChild(h("small", null, String(candidato.quality_score || candidato.score || "—") + "/100"));
      portaAtual.candidatos.appendChild(b);
    });
    portaAtual.analise.textContent = atual.promptAnalise ?
      "Ponte visual: " + String(atual.promptAnalise.visual_bridge || "movimento compartilhado") : "";
  }

  function preencherParametrosModelo() {
    var atual, modelo, resolucoes, duracoes;
    if (!portaAtual) { return; }
    atual = runtime.estado();
    modelo = modeloPorId(portaAtual.modeloVideo.value || atual.modeloVideo);
    resolucoes = modelo && modelo.supported_resolutions && modelo.supported_resolutions.length ?
      modelo.supported_resolutions.slice() : ["720p", "1080p"];
    duracoes = modelo && modelo.supported_durations && modelo.supported_durations.length ?
      modelo.supported_durations.slice() : [2, 3, 4, 5, 6, 8, 10];
    duracoes.sort(function (a, b) { return Number(a) - Number(b); });
    preencherSelect(portaAtual.resolucao, resolucoes, atual.resolucao || runtime.ajustes().resolucao);
    preencherSelect(portaAtual.duracao, duracoes, atual.duracao || runtime.ajustes().duracao,
      function (valor) { return String(valor) + " s"; });
  }

  function renderCatalogo() {
    var atual, disponiveis, visao, modeloAntes;
    if (!portaAtual) { return; }
    atual = runtime.estado();
    modeloAntes = portaAtual.modeloVideo.value || atual.modeloVideo || runtime.ajustes().modeloVideo;
    disponiveis = preencherModelosVideo();
    preencherSelect(portaAtual.modeloVideo, disponiveis.map(function (modelo) { return modelo.id; }),
      modeloAntes, function (id) {
        var modelo = modeloPorId(id);
        return modelo && (modelo.name || modelo.id) || id;
      });
    if (portaAtual.modeloVideo.value) { atual.modeloVideo = portaAtual.modeloVideo.value; }
    visao = runtime.catalogo().visao || [];
    limparElemento(portaAtual.listaVisao);
    visao.forEach(function (modeloVisao) {
      var op = document.createElement("option");
      op.value = modeloVisao.id;
      op.label = modeloVisao.name || modeloVisao.id;
      portaAtual.listaVisao.appendChild(op);
    });
    if (document.activeElement !== portaAtual.modeloPrompt) {
      portaAtual.modeloPrompt.value = atual.modeloPrompt || runtime.ajustes().modeloPrompt;
    }
    preencherParametrosModelo();
  }

  function idadeCurta(ts) {
    var segundos = Math.max(0, (Date.now() - Number(ts || 0)) / 1000);
    if (segundos < 90) { return "agora"; }
    if (segundos < 3600) { return Math.round(segundos / 60) + " min"; }
    if (segundos < 86400) { return Math.round(segundos / 3600) + " h"; }
    return Math.round(segundos / 86400) + " d";
  }

  function estadoJob(job) {
    var rotulos = {
      pending: "na fila", in_progress: "gerando", completed: "pronta",
      inserted: "inserida", discarded: "descartada", erro: "falhou", failed: "falhou"
    };
    return rotulos[job.status] || String(job.status || "sem estado");
  }

  function reabrirNoEditor(job) {
    return Promise.resolve().then(function () {
      return runtime.reabrir(job);
    }).then(function () {
      fecharPrevia();
      render();
      if (portaAtual && portaAtual.root.scrollIntoView) { portaAtual.root.scrollIntoView(); }
      if (VIBE.ui && VIBE.ui.toast) {
        VIBE.ui.toast("Geração reaberta — ajuste o que quiser antes de gerar de novo.", "info");
      }
    }, function (e) {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(runtime.erroLeigo(e), "erro"); }
    });
  }

  function inserirJob(job, botaoInserir) {
    if (botaoInserir) { botaoInserir.disabled = true; botaoInserir.textContent = "Inserindo..."; }
    return runtime.inserir(job).then(function () {
      render();
      if (botaoInserir) { botaoInserir.disabled = false; botaoInserir.textContent = "Inserir de novo"; }
    }, function () {
      if (botaoInserir) { botaoInserir.disabled = false; botaoInserir.textContent = "Inserir"; }
    });
  }

  function renderHistorico() {
    var lista;
    if (!portaAtual) { return; }
    lista = runtime.listarJobs().slice(0, 24);
    limparElemento(portaAtual.historico);
    if (!lista.length) {
      portaAtual.historico.appendChild(h("div", "gen-vazio", "As gerações concluídas aparecem aqui."));
      return;
    }
    lista.forEach(function (job) {
      var card = h("div", "gen-job" + (job.status === "discarded" ? " descartada" : "") +
        (job.status === "erro" || job.status === "failed" ? " falhou" : ""));
      var principal = job.status === "discarded" ? h("div", "gen-job-main") :
        botao("gen-job-main", null, function () { abrirPrevia(job); });
      var thumb = h("div", "gen-job-thumb");
      var thumbArquivo = job.pngIn || job.pngOut;
      var info = String(job.modelo || "modelo").split("/").pop() + " · " +
        String(job.duracao || "—") + " s · " + idadeCurta(job.createdAt);
      if (env.isCEP && thumbArquivo) {
        var img = document.createElement("img");
        img.alt = "Frame da geração";
        img.src = urlArquivo(thumbArquivo);
        thumb.appendChild(img);
      } else if (VIBE.icons && VIBE.icons.el) {
        thumb.appendChild(VIBE.icons.el("play", 16));
      }
      principal.appendChild(thumb);
      principal.appendChild(h("div", "gen-job-info", info));
      principal.appendChild(h("div", "gen-job-estado", estadoJob(job)));
      card.appendChild(principal);
      var acoes = h("div", "gen-job-acoes");
      if (job.status !== "discarded") {
        acoes.appendChild(botao("btn sec", "Reabrir", function (evento) {
          evento.stopPropagation();
          reabrirNoEditor(job);
        }));
      }
      if (job.mp4 && job.status !== "discarded") {
        acoes.appendChild(botao("btn sec", "Inserir", function (evento) {
          evento.stopPropagation();
          inserirJob(job, evento.currentTarget);
        }));
      }
      acoes.appendChild(botao("btn sec" + (job.feedback === "gostei" ? " on" : ""), "Gostei", function (evento) {
        evento.stopPropagation();
        runtime.feedback(job, "gostei").then(render, function () {});
      }));
      acoes.appendChild(botao("btn sec" + (job.feedback === "nao_gostei" ? " on" : ""), "Não gostei", function (evento) {
        evento.stopPropagation();
        runtime.feedback(job, "nao_gostei").then(render, function () {});
      }));
      card.appendChild(acoes);
      portaAtual.historico.appendChild(card);
    });
  }

  function fecharPrevia() {
    if (overlayAtual && overlayAtual.parentNode) { overlayAtual.parentNode.removeChild(overlayAtual); }
    overlayAtual = null;
  }

  function abrirPrevia(job) {
    var overlay, card, midia, info, acoes, inserir, falhou;
    if (job && job.status === "discarded") {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("Essa geração foi descartada.", "info"); }
      return;
    }
    if (!job || !job.mp4) {
      if (VIBE.ui && VIBE.ui.toast) {
        falhou = job && (job.status === "erro" || job.status === "failed");
        VIBE.ui.toast(falhou ? runtime.erroLeigo(new Error(String(job.erro ||
          "o provedor não explicou o motivo"))) :
          "Essa geração ainda não terminou. O card atualiza sozinho.", falhou ? "erro" : "info");
      }
      return;
    }
    fecharPrevia();
    overlay = h("div", "gen-overlay");
    card = h("div", "gen-overlay-card");
    if (env.isCEP) {
      midia = document.createElement("video");
      midia.className = "gen-player";
      midia.controls = true;
      midia.loop = true;
      midia.src = urlArquivo(job.mp4);
    } else {
      midia = h("div", "gen-mock-player", "Prévia simulada da geração");
    }
    card.appendChild(midia);
    info = String(job.modelo || "modelo") + " · " + String(job.duracao || "—") + " s · " +
      String(job.resolucao || "—") + " · " + estadoApi.formatarUsd(job.custo);
    card.appendChild(h("div", "gen-overlay-info", info));
    acoes = h("div", "gen-overlay-acoes");
    inserir = botao("btn cta fam-ia", job.status === "inserted" ? "Inserir de novo" : "Inserir", function () {
      inserirJob(job, inserir);
    });
    acoes.appendChild(inserir);
    acoes.appendChild(botao("btn sec", "Regenerar", function () {
      fecharPrevia();
      runtime.regenerar(job).then(render, function () {});
    }));
    acoes.appendChild(botao("btn sec", "Reabrir no editor", function () { reabrirNoEditor(job); }));
    acoes.appendChild(botao("btn sec", "Descartar", function () {
      runtime.descartar(job).then(function () { fecharPrevia(); render(); }, function () {});
    }));
    acoes.appendChild(botao("btn sec" + (job.feedback === "gostei" ? " on" : ""), "Gostei", function () {
      runtime.feedback(job, "gostei").then(function (atualizado) { fecharPrevia(); abrirPrevia(atualizado); render(); }, function () {});
    }));
    acoes.appendChild(botao("btn sec" + (job.feedback === "nao_gostei" ? " on" : ""), "Não gostei", function () {
      runtime.feedback(job, "nao_gostei").then(function (atualizado) { fecharPrevia(); abrirPrevia(atualizado); render(); }, function () {});
    }));
    acoes.appendChild(botao("btn sec", "Fechar", fecharPrevia));
    card.appendChild(acoes);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    overlayAtual = overlay;
  }

  function atualizarGerar() {
    var atual, modo, geravel;
    if (!portaAtual) { return; }
    atual = runtime.estado();
    modo = estadoApi.derivarModo(atual);
    geravel = modo === "transicao" || modo === "img2vid";
    portaAtual.btnGerar.disabled = portaAtual.gerando || !geravel ||
      !String(atual.prompt || "").replace(/^\s+|\s+$/g, "") || !portaAtual.modeloVideo.value;
  }

  function render() {
    var atual, modo, modelos, modelo, custo, modoTexto, temChave;
    if (!portaAtual || portaAtual.root.isConnected === false) { return; }
    atual = runtime.estado();
    modo = estadoApi.derivarModo(atual);
    renderSlot(portaAtual.slotIn, atual.slotIn, "IN");
    renderSlot(portaAtual.slotOut, atual.slotOut, "OUT");
    modoTexto = modo === "transicao" ? "Transição IA" : modo === "img2vid" ?
      "Geração guiada por quadro" : "defina IN ou OUT";
    portaAtual.modo.textContent = modoTexto;
    portaAtual.frames.value = String(runtime.ajustes().framesPorLado);
    renderCatalogo();
    modelos = preencherModelosVideo();
    modelo = modeloPorId(portaAtual.modeloVideo.value) || (modelos.length ? modelos[0] : null);
    if (document.activeElement !== portaAtual.prompt) {
      portaAtual.prompt.value = atual.prompt || runtime.ajustes().rascunho || "";
      ajustarAlturaPrompt();
    }
    renderCandidatos();
    custo = estimarGeracao(modelo, Number(portaAtual.duracao.value), portaAtual.resolucao.value);
    portaAtual.custo.textContent = custo == null ? "custo indisponível para este modelo" :
      "custo estimado ≈ " + estadoApi.formatarUsd(custo).replace(".", ",");
    temChave = !env.isCEP || !!chaveApi();
    portaAtual.aviso.style.display = temChave ? "none" : "";
    portaAtual.btnAuto.disabled = modo !== "transicao";
    renderHistorico();
    atualizarGerar();
  }

  function promptAutomaticoUi() {
    var atual = runtime.estado();
    return runtime.promptAutomatico({
      modelo: portaAtual.modeloPrompt.value,
      modeloVideo: portaAtual.modeloVideo.value,
      duracao: Number(portaAtual.duracao.value)
    }).then(function () { render(); }, function () {});
  }

  function dispararGeracao() {
    var atual = runtime.estado();
    return runtime.gerar({
      prompt: portaAtual.prompt.value,
      modelo: portaAtual.modeloVideo.value || atual.modeloVideo,
      duracao: Number(portaAtual.duracao.value),
      resolucao: portaAtual.resolucao.value
    }).then(function () { render(); }, function () {});
  }

  function montarPorta(container) {
    var root, origem, secPrompt, geracao, historico, slots, setaSlots, linhaOrigem;
    var promptLinha, params, aviso, abrirConfig;
    injetarCss();
    root = h("div", "gen-root fam-ia");
    origem = secao("origem", "Origem", "origem");
    secPrompt = secao("prompt", "Prompt");
    geracao = secao("geracao", "Geração");
    historico = secao("historico", "Últimas gerações");

    slots = h("div", "gen-slots");
    portaAtual = {
      root: root,
      slotIn: h("div", "gen-slot"),
      slotOut: h("div", "gen-slot"),
      modo: h("span", "gen-chip"),
      beta: h("span", "gen-beta", "Beta"),
      frames: criarSelect("gen-frames", "Frames por lado"),
      btnCorte: botao("btn sec", "Pegar corte selecionado"),
      btnIn: botao("btn sec", "Definir IN"),
      btnOut: botao("btn sec", "Definir OUT"),
      prompt: h("textarea", "gen-textarea"),
      modeloPrompt: h("input", "gen-prompt-modelo"),
      listaVisao: document.createElement("datalist"),
      btnAuto: botao("btn sec", "Prompt automático"),
      candidatos: h("div", "gen-candidatos"),
      analise: h("div", "gen-analise"),
      modeloVideo: criarSelect(null, "Modelo de vídeo"),
      duracao: criarSelect(null, "Duração"),
      resolucao: criarSelect(null, "Resolução"),
      custo: h("div", "gen-custo", "custo estimado —"),
      aviso: h("div", "gen-aviso"),
      btnGerar: botao("btn cta fam-ia gen-gerar", "Gerar transição"),
      historico: h("div", "gen-historico"),
      gerando: false
    };
    portaAtual.prompt.setAttribute("aria-label", "Prompt da transição");
    portaAtual.prompt.placeholder = "Descreva o movimento que liga os dois takes";
    portaAtual.modeloPrompt.type = "text";
    portaAtual.modeloPrompt.setAttribute("aria-label", "Modelo de visão");
    portaAtual.modeloPrompt.setAttribute("list", "gen-lista-visao");
    portaAtual.listaVisao.id = "gen-lista-visao";
    preencherSelect(portaAtual.frames, [1, 2, 3], runtime.ajustes().framesPorLado,
      function (valor) { return valor + (Number(valor) === 1 ? " frame por lado" : " frames por lado"); });

    slots.appendChild(portaAtual.slotIn);
    setaSlots = h("div", "gen-seta", "→");
    slots.appendChild(setaSlots);
    slots.appendChild(portaAtual.slotOut);
    origem.corpo.appendChild(slots);
    linhaOrigem = h("div", "gen-row");
    linhaOrigem.appendChild(portaAtual.modo);
    linhaOrigem.appendChild(portaAtual.beta);
    linhaOrigem.appendChild(portaAtual.frames);
    origem.corpo.appendChild(linhaOrigem);
    linhaOrigem = h("div", "gen-row");
    linhaOrigem.appendChild(portaAtual.btnCorte);
    linhaOrigem.appendChild(portaAtual.btnIn);
    linhaOrigem.appendChild(portaAtual.btnOut);
    origem.corpo.appendChild(linhaOrigem);

    secPrompt.corpo.appendChild(portaAtual.prompt);
    promptLinha = h("div", "gen-row");
    promptLinha.appendChild(portaAtual.modeloPrompt);
    promptLinha.appendChild(portaAtual.listaVisao);
    promptLinha.appendChild(portaAtual.btnAuto);
    secPrompt.corpo.appendChild(promptLinha);
    secPrompt.corpo.appendChild(portaAtual.candidatos);
    secPrompt.corpo.appendChild(portaAtual.analise);

    params = h("div", "gen-params");
    params.appendChild(portaAtual.modeloVideo);
    params.appendChild(portaAtual.duracao);
    params.appendChild(portaAtual.resolucao);
    geracao.corpo.appendChild(params);
    geracao.corpo.appendChild(portaAtual.custo);
    aviso = portaAtual.aviso;
    aviso.appendChild(h("span", null, "Falta a chave de geração de vídeo."));
    abrirConfig = botao("btn sec", "Abrir Configurações", function () {
      if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("config"); }
    });
    aviso.appendChild(abrirConfig);
    geracao.corpo.appendChild(aviso);
    geracao.corpo.appendChild(portaAtual.btnGerar);
    historico.corpo.appendChild(portaAtual.historico);

    root.appendChild(origem.el);
    root.appendChild(secPrompt.el);
    root.appendChild(geracao.el);
    root.appendChild(historico.el);
    container.appendChild(root);

    portaAtual.btnCorte.addEventListener("click", function () { runtime.pegarCorte().then(render, function () {}); });
    portaAtual.btnIn.addEventListener("click", function () { runtime.pegarUm("in").then(render, function () {}); });
    portaAtual.btnOut.addEventListener("click", function () { runtime.pegarUm("out").then(render, function () {}); });
    portaAtual.frames.addEventListener("change", aoMudarFrames);
    portaAtual.prompt.addEventListener("input", aoDigitarPrompt);
    portaAtual.modeloPrompt.addEventListener("change", function () {
      runtime.estado().modeloPrompt = portaAtual.modeloPrompt.value;
      runtime.salvarAjustes({ modeloPrompt: portaAtual.modeloPrompt.value });
    });
    portaAtual.btnAuto.addEventListener("click", promptAutomaticoUi);
    portaAtual.modeloVideo.addEventListener("change", aoMudarModeloVideo);
    portaAtual.duracao.addEventListener("change", aoMudarDuracao);
    portaAtual.resolucao.addEventListener("change", aoMudarResolucao);
    portaAtual.btnGerar.addEventListener("click", dispararGeracao);

    // A assinatura pertence à porta: o runtime descarta o ouvinte assim que
    // root.isConnected fica falso. O polling dos jobs é a exceção persistente.
    runtime.assinar(function (evento) {
      if (!portaAtual || portaAtual.root !== root || root.isConnected === false) { return; }
      if (evento.tipo === "captura") { travarCaptura(evento.dados && evento.dados.ocupada); }
      else if (evento.tipo === "geracao") { travarGeracao(evento.dados && evento.dados.ocupada); }
      else if (evento.tipo === "prompt") { travarPrompt(evento.dados && evento.dados.ocupada); }
      if (evento.tipo === "concluido" && evento.dados) { render(); abrirPrevia(evento.dados); }
      else if (evento.tipo !== "captura" && evento.tipo !== "geracao" && evento.tipo !== "prompt") { render(); }
    }, root);
    render();
    runtime.iniciar().then(render, function () {});
  }

  VIBE.gen.mockPlano = mockPlano;
  VIBE.gen.runtime = {
    iniciar: iniciar,
    estado: function () { return estado; },
    catalogo: function () { return catalogo; },
    ajustes: ajustes,
    salvarAjustes: salvarAjustes,
    pegarCorte: pegarCorte,
    pegarUm: pegarUm,
    limparSlot: limparSlot,
    promptAutomatico: promptAutomatico,
    gerar: gerar,
    inserir: inserir,
    regenerar: regenerarJob,
    reabrir: carregarJobNoEditor,
    feedback: registrarFeedback,
    descartar: descartar,
    listarJobs: function () { return jobsStore ? jobsStore.listar() : []; },
    assinar: assinar,
    erroLeigo: erroLeigoGen,
    frameParaApi: frameParaApi
  };
  runtime = VIBE.gen.runtime;

  VIBE.acoes = VIBE.acoes || {};
  VIBE.tools = VIBE.tools || {};
  VIBE.tools.gen = montarPorta;
  VIBE.acoes.gen = {
    id: "gen", nome: "Transição IA · Beta", familia: "ia", icone: "gen",
    porta: true, padrao: {},
    obs: "captura o corte, mostra o custo e só gera quando você apertar Gerar transição",
    rodar: function () {
      if (VIBE.nav && VIBE.nav.abrirFerramenta) { VIBE.nav.abrirFerramenta("gen"); }
      return Promise.resolve(null);
    }
  };

  if (VIBE.sequenceContext && VIBE.sequenceContext.assinar) {
    VIBE.sequenceContext.assinar(function (evento) {
      var id = String(evento && evento.projectId || "");
      if (evento && evento.tipo === "contexto" && evento.contexto &&
          String(evento.contexto.sequenceID || "")) {
        if (VIBE.estado && VIBE.estado.sucessoFalha) {
          VIBE.estado.sucessoFalha(FALHA_SEM_SEQUENCIA);
        }
      }
      if (evento && evento.tipo === "projeto-trocando") {
        limparProjetoAtivo(false);
        return;
      }
      if (evento && evento.tipo === "projeto-pronto" &&
          (!jobsStore || !projetoAtivoId || (id && id !== projetoAtivoId))) {
        iniciar().then(function () {}, function () {});
      }
    });
  }

  setTimeout(function () { iniciar().then(function () {}, function () {}); }, 0);
})();
