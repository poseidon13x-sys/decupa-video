(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.gen = VIBE.gen || {};

  // Estado da tela unica adaptativa: o modo nasce do que esta preenchido.
  function derivarModo(dados) {
    dados = dados || {};
    if (dados.slotIn && dados.slotOut) { return "transicao"; }
    if (dados.slotIn || dados.slotOut) { return "img2vid"; }
    return dados.saida === "imagem" ? "txt2img" : "txt2vid";
  }

  // Papeis de frame que a geracao atual exige do modelo de video.
  function framesExigidos(dados) {
    dados = dados || {};
    if (dados.slotIn && dados.slotOut) { return ["first_frame", "last_frame"]; }
    if (dados.slotIn) { return ["first_frame"]; }
    if (dados.slotOut) { return ["last_frame"]; }
    return [];
  }

  // Onde inserir a geracao (genInserir centraliza em corteTicks):
  // transicao usa o corte capturado; IN sozinho emenda logo depois do ultimo
  // frame do clipe; OUT sozinho termina exatamente onde o clipe comeca.
  function centroInsercao(dados) {
    var metade, inicio, centro;
    dados = dados || {};
    if (dados.slotIn && dados.slotOut) {
      if (!dados.corte) { return null; }
      return {
        corteTicks: String(dados.corte.corteTicks),
        trackTopo: dados.corte.trackTopo != null ? dados.corte.trackTopo : 0
      };
    }
    metade = (dados.duracaoSeg * dados.ticksSeg) / 2;
    if (dados.slotIn) {
      inicio = parseFloat(dados.slotIn.ticks) + (dados.timebaseTicks || 0);
      return {
        corteTicks: String(inicio + metade),
        trackTopo: dados.slotIn.track != null ? dados.slotIn.track : 0
      };
    }
    if (dados.slotOut) {
      centro = Math.max(metade, parseFloat(dados.slotOut.ticks) - metade);
      return {
        corteTicks: String(centro),
        trackTopo: dados.slotOut.track != null ? dados.slotOut.track : 0
      };
    }
    return null;
  }

  function criarEstado() {
    return {
      slotIn: null,
      slotOut: null,
      saida: "video",
      prompt: "",
      modeloVideo: null,
      modeloPrompt: "google/gemini-2.5-flash",
      duracao: 4,
      resolucao: null,
      corte: null,
      candidatosPrompt: [],
      promptMeta: null,
      promptAnalise: null
    };
  }

  // Estimativa de custo a partir dos pricing_skus reais do OpenRouter.
  function numero(valor) {
    return valor === undefined || valor === null ? null : Number(valor);
  }

  function precoSegundoUsd(skus, resolucao) {
    var usdRes, centsRes, docRes, usd, cents, doc, variantes, chave, valor;
    if (!skus || typeof skus !== "object") { return null; }
    if (resolucao) {
      usdRes = numero(skus["duration_seconds_" + resolucao]);
      if (usdRes !== null) { return usdRes; }
      centsRes = numero(skus["cents_per_video_output_second_" + resolucao]);
      if (centsRes !== null) { return centsRes / 100; }
      docRes = numero(skus["per-video-second-" + resolucao]);
      if (docRes !== null) { return docRes; }
    }
    usd = numero(skus.duration_seconds);
    if (usd !== null) { return usd; }
    cents = numero(skus.cents_per_second_output);
    if (cents !== null) { return cents / 100; }
    doc = numero(skus["per-video-second"]);
    if (doc !== null) { return doc; }
    // Sem base: usa a menor variante por resolucao como aproximacao.
    variantes = [];
    for (chave in skus) {
      if (!Object.prototype.hasOwnProperty.call(skus, chave) ||
          !/^duration_seconds_|^cents_per_video_output_second_/.test(chave)) { continue; }
      valor = numero(skus[chave]);
      if (/^cents/.test(chave) && valor !== null) { valor = valor / 100; }
      if (valor !== null) { variantes.push(valor); }
    }
    return variantes.length ? Math.min.apply(Math, variantes) : null;
  }

  function estimarVideoUsd(skus, opcoes) {
    var duracao, resolucao, imagensInput, porSeg, total, porImagem, piso;
    if (!skus || typeof skus !== "object") { return null; }
    opcoes = opcoes || {};
    duracao = opcoes.duracao;
    resolucao = opcoes.resolucao;
    imagensInput = opcoes.imagensInput === undefined ? 0 : opcoes.imagensInput;
    porSeg = precoSegundoUsd(skus, resolucao);
    total = null;
    if (porSeg !== null) { total = porSeg * duracao; }
    else if (skus["per-video"] !== undefined) { total = numero(skus["per-video"]); }
    if (total === null) { return null; }
    porImagem = numero(skus.cents_per_image_input);
    if (porImagem !== null) { total += (porImagem / 100) * imagensInput; }
    piso = numero(skus.minimum_cents_per_generation);
    if (piso !== null) { total = Math.max(total, piso / 100); }
    return total;
  }

  function estimarChatUsd(pricing, tokens) {
    tokens = tokens || {};
    if (!pricing) { return null; }
    return Number(pricing.prompt || 0) * tokens.tokensIn +
      Number(pricing.completion || 0) * tokens.tokensOut;
  }

  function formatarUsd(valor) {
    if (valor === null || valor === undefined || isNaN(valor)) { return "—"; }
    if (valor >= 0.01) { return "US$ " + valor.toFixed(2); }
    return "US$ " + Number(valor.toPrecision(2));
  }

  // Capacidade de transicao: aceita first_frame E last_frame.
  function suportaTransicao(modelo) {
    return suportaFrames(modelo, ["first_frame", "last_frame"]);
  }

  // Capacidade generica: o modelo aceita todos os papeis de frame exigidos.
  function suportaFrames(modelo, exigidos) {
    var frames = modelo && modelo.supported_frame_images || [];
    var pedidos = exigidos || [];
    var i;
    for (i = 0; i < pedidos.length; i += 1) {
      if (frames.indexOf(pedidos[i]) < 0) { return false; }
    }
    return true;
  }

  // Store persistente de jobs de geracao em <dir>/jobs.json.
  function criarStore(dir, fs) {
    var arquivo = dir.replace(/[\\/]+$/, "") + "/jobs.json";
    var jobs = ler();

    function ler() {
      var bruto, dados;
      try {
        bruto = fs.readFileSync(arquivo, "utf8");
        dados = JSON.parse(bruto);
        return Array.isArray(dados) ? dados : [];
      } catch (eLeitura) {
        return [];
      }
    }

    function gravar() {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(arquivo, JSON.stringify(jobs, null, 2));
    }

    function indicePorId(id) {
      var i;
      for (i = 0; i < jobs.length; i += 1) {
        if (jobs[i].id === id) { return i; }
      }
      return -1;
    }

    function mesclar(base, patch) {
      var resultado = {};
      var chave;
      for (chave in (base || {})) {
        if (Object.prototype.hasOwnProperty.call(base, chave)) { resultado[chave] = base[chave]; }
      }
      for (chave in (patch || {})) {
        if (Object.prototype.hasOwnProperty.call(patch, chave)) { resultado[chave] = patch[chave]; }
      }
      return resultado;
    }

    return {
      listar: function () {
        return jobs.slice().sort(function (a, b) {
          return (b.createdAt || 0) - (a.createdAt || 0);
        });
      },
      pendentes: function () {
        return jobs.filter(function (job) {
          return job.status === "pending" || job.status === "in_progress";
        });
      },
      upsert: function (job) {
        var indice = indicePorId(job.id);
        if (indice >= 0) { jobs[indice] = mesclar(jobs[indice], job); }
        else { jobs.push(job); }
        gravar();
      },
      marcar: function (id, status, extras) {
        var indice = indicePorId(id);
        var patch;
        extras = extras || {};
        if (indice < 0) { return; }
        patch = mesclar(extras, { status: status });
        jobs[indice] = mesclar(jobs[indice], patch);
        gravar();
      },
      novoId: function () {
        return "dg-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
      }
    };
  }

  function semBarra(p) {
    return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "");
  }

  function caminhos(pastaTrabalho, tmp) {
    var raiz = semBarra(pastaTrabalho) + "/gen";
    return {
      raiz: raiz,
      jobs: raiz + "/jobs.json",
      geracoes: raiz + "/geracoes",
      frames: raiz + "/frames",
      cacheModelos: semBarra(tmp) + "/gen-cache-modelos.json"
    };
  }

  function cacheValido(cache, agora) {
    return !!(cache && Number(cache.quando) > 0 &&
      Number(agora) - Number(cache.quando) < 3600000);
  }

  VIBE.gen.estado = {
    derivarModo: derivarModo,
    framesExigidos: framesExigidos,
    centroInsercao: centroInsercao,
    criarEstado: criarEstado,
    precoSegundoUsd: precoSegundoUsd,
    estimarVideoUsd: estimarVideoUsd,
    estimarChatUsd: estimarChatUsd,
    formatarUsd: formatarUsd,
    suportaTransicao: suportaTransicao,
    suportaFrames: suportaFrames,
    criarStore: criarStore,
    caminhos: caminhos,
    cacheValido: cacheValido
  };
})();
