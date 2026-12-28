/* DECUPA.VIDEO v4 — eleven.js
   Cliente ElevenLabs do painel CEP. Só este módulo conhece HTTP, key, formatos,
   capabilities e PCM. Em navegador dev devolve catálogo/geração simulados.
   Contrato API 07/08/2026: /v1/models expõe can_do_text_to_speech, mas NÃO
   expõe booleano de language_code; Turbo v2.5 e Flash v2.5 são a whitelist
   aprovada, enquanto Multilingual v2 e v3 usam detecção automática. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var API_HOST = "api.elevenlabs.io";
  var CACHE_VOZES_MS = 60000;
  var TIMEOUT_LISTA_MS = 30000;
  var TIMEOUT_GERAR_MS = 120000;
  var MODELOS = {
    eleven_multilingual_v2: "Multilingual v2",
    eleven_v3: "Eleven v3",
    eleven_turbo_v2_5: "Turbo v2.5",
    eleven_flash_v2_5: "Flash v2.5"
  };
  var FORMATOS = {
    pcm_44100: { id: "pcm_44100", nome: "WAV 44.1 kHz", ext: "wav", pcm: true, sampleRate: 44100 },
    pcm_24000: { id: "pcm_24000", nome: "WAV 24 kHz", ext: "wav", pcm: true, sampleRate: 24000 },
    mp3_44100_192: { id: "mp3_44100_192", nome: "MP3 192 kbps", ext: "mp3", pcm: false, sampleRate: 44100 },
    mp3_44100_128: { id: "mp3_44100_128", nome: "MP3 128 kbps", ext: "mp3", pcm: false, sampleRate: 44100 }
  };
  var FORMATO_ABAIXO = {
    pcm_44100: "WAV 24 kHz",
    pcm_24000: "MP3 128 kbps",
    mp3_44100_192: "MP3 128 kbps",
    mp3_44100_128: "WAV 24 kHz"
  };
  var cacheVozes = null;
  var cacheVozesEm = 0;

  function rejeitar(e) { return Promise.reject(e); }
  function modeloId(modelo) {
    return String((modelo && modelo.model_id) || modelo || "");
  }
  function clamp01(valor, padrao) {
    var n = Number(valor);
    if (!isFinite(n)) { n = padrao; }
    return Math.max(0, Math.min(1, n));
  }
  function aceitaLanguageCode(modelo) {
    var id = modeloId(modelo);
    return id === "eleven_turbo_v2_5" || id === "eleven_flash_v2_5";
  }
  function mapearVoiceSettings(modelo, ajustes) {
    ajustes = ajustes || {};
    if (modeloId(modelo) === "eleven_v3") {
      var bruto = Number(ajustes.stability);
      if (!isFinite(bruto)) { bruto = 0.5; }
      var opcoes = [0, 0.5, 1], melhor = 0.5, distancia = 99;
      for (var i = 0; i < opcoes.length; i++) {
        var d = Math.abs(opcoes[i] - bruto);
        if (d < distancia) { distancia = d; melhor = opcoes[i]; }
      }
      return { stability: melhor };
    }
    return {
      stability: clamp01(ajustes.stability, 0.5),
      similarity_boost: clamp01(ajustes.similarity_boost, 0.75),
      style: clamp01(ajustes.style, 0)
    };
  }
  function formatoInfo(id) {
    return FORMATOS[id] || FORMATOS.pcm_44100;
  }
  function bufferCtor(buffer) {
    if (buffer && buffer.constructor && buffer.constructor.alloc) { return buffer.constructor; }
    if (typeof Buffer !== "undefined" && Buffer.alloc) { return Buffer; }
    if (window.cep_node && window.cep_node.require) {
      return window.cep_node.require("buffer").Buffer;
    }
    throw new Error("Buffer indisponível");
  }
  function pcmParaWav(buffer, sampleRate) {
    var pcm = buffer || [];
    var B = bufferCtor(buffer);
    var taxa = Number(sampleRate) || 44100;
    var wav = B.alloc(44 + pcm.length);
    wav.write("RIFF", 0, 4, "ascii");
    wav.writeUInt32LE(36 + pcm.length, 4);
    wav.write("WAVE", 8, 4, "ascii");
    wav.write("fmt ", 12, 4, "ascii");
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(taxa, 24);
    wav.writeUInt32LE(taxa * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36, 4, "ascii");
    wav.writeUInt32LE(pcm.length, 40);
    B.from(pcm).copy(wav, 44);
    return wav;
  }
  function chave() {
    var env = {};
    try {
      env = VIBE.ajustes && VIBE.ajustes.lerEnv ? VIBE.ajustes.lerEnv() : {};
    } catch (e) { env = {}; }
    return String(env.ELEVENLABS_API_KEY || "").trim();
  }
  function erroComCodigo(codigo, mensagem) {
    var e = new Error(mensagem || codigo);
    e.code = codigo;
    return e;
  }
  function mensagemApi(buffer) {
    var txt = "";
    try { txt = buffer.toString("utf8"); } catch (e) { txt = ""; }
    try {
      var obj = JSON.parse(txt);
      if (typeof obj.detail === "string") { return obj.detail; }
      if (obj.detail && obj.detail.message) { return String(obj.detail.message); }
      if (obj.message) { return String(obj.message); }
    } catch (e2) {}
    return txt.slice(0, 400);
  }
  function erroHttp(status, buffer) {
    var e = new Error("ElevenLabs respondeu " + status);
    e.status = Number(status) || 0;
    e.apiMessage = mensagemApi(buffer);
    return e;
  }
  function erroLeigo(erro, formatoId) {
    var e = erro || {};
    var status = Number(e.status) || 0;
    var codigo = String(e.code || "");
    var api = String(e.apiMessage || e.message || "").toLowerCase();
    if (codigo === "SEM_KEY") {
      return "Falta a chave da ElevenLabs. Abra Configurações, preencha ElevenLabs e salve.";
    }
    if (status === 401) {
      return "A chave da ElevenLabs não foi aceita. Confira o campo ElevenLabs em Configurações.";
    }
    if (status === 402) {
      return "A cota da ElevenLabs acabou. Recarregue o plano ou aguarde a renovação.";
    }
    if (status === 429) {
      return "A cota da ElevenLabs atingiu o limite agora. Aguarde a liberação ou confira seu plano.";
    }
    if ((status === 400 || status === 422) &&
        /(output.?format|subscription|tier|pcm_44100|mp3_44100_192)/i.test(api)) {
      return "Seu plano da ElevenLabs não liberou esse formato. Escolha " +
        (FORMATO_ABAIXO[formatoId] || "um formato abaixo") + " e tente de novo.";
    }
    if (codigo === "ETIMEDOUT" || /timeout|timed out/i.test(api)) {
      return "A ElevenLabs demorou demais para responder. Tente de novo em instantes.";
    }
    if (/sem sequência/i.test(api)) { return "Abra uma sequência no Premiere primeiro."; }
    if (/nenhuma trilha de áudio livre/i.test(api)) {
      return "Não há faixa de áudio livre nesse ponto. Abra espaço ou destrave uma faixa e tente de novo.";
    }
    var msg = String(e.apiMessage || e.message || e || "").replace(/^ERRO\s*/i, "").trim();
    if (msg.length > 120) { msg = msg.slice(0, 118) + "…"; }
    return msg ? "Não consegui gerar a narração: " + msg :
      "Não consegui gerar a narração. Tente de novo.";
  }
  function requisitar(opcoes) {
    if (!VIBE.env || !VIBE.env.isCEP) {
      return rejeitar(erroComCodigo("SEM_CEP", "requisição real indisponível no navegador"));
    }
    return new Promise(function (resolve, reject) {
      var https, B;
      try {
        https = window.cep_node.require("https");
        B = window.cep_node.require("buffer").Buffer;
      } catch (eReq) {
        reject(erroComCodigo("SEM_HTTPS", "HTTPS do painel indisponível"));
        return;
      }
      var corpo = opcoes.body == null ? null : JSON.stringify(opcoes.body);
      var headers = {}, k;
      for (k in (opcoes.headers || {})) {
        if (opcoes.headers.hasOwnProperty(k)) { headers[k] = opcoes.headers[k]; }
      }
      if (corpo != null) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = B.byteLength(corpo, "utf8");
      }
      var req = https.request({
        hostname: API_HOST,
        port: 443,
        path: opcoes.path,
        method: opcoes.method || "GET",
        headers: headers
      }, function (res) {
        var partes = [];
        res.on("data", function (parte) { partes.push(B.from(parte)); });
        res.on("end", function () {
          var buffer = B.concat(partes);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ status: res.statusCode, headers: res.headers || {}, buffer: buffer });
            return;
          }
          reject(erroHttp(res.statusCode, buffer));
        });
      });
      req.setTimeout(opcoes.timeoutMs || TIMEOUT_LISTA_MS, function () {
        var eTempo = erroComCodigo("ETIMEDOUT", "timeout ElevenLabs");
        req.destroy(eTempo);
      });
      req.on("error", function (e) { reject(e); });
      if (corpo != null) { req.write(corpo, "utf8"); }
      req.end();
    });
  }
  function jsonDaResposta(resposta) {
    try { return JSON.parse(resposta.buffer.toString("utf8")); }
    catch (e) { throw new Error("A ElevenLabs devolveu dados inválidos."); }
  }
  function listarVozesPagina(apiKey, token, acumuladas) {
    var path = "/v2/voices?page_size=100&include_total_count=false";
    if (token) { path += "&next_page_token=" + encodeURIComponent(token); }
    return requisitar({
      path: path,
      headers: { "xi-api-key": apiKey },
      timeoutMs: TIMEOUT_LISTA_MS
    }).then(function (resposta) {
      var obj = jsonDaResposta(resposta);
      var todas = acumuladas.concat(obj.voices || []);
      if (obj.has_more && obj.next_page_token) {
        return listarVozesPagina(apiKey, obj.next_page_token, todas);
      }
      var vistas = {}, unicas = [];
      todas.forEach(function (voz) {
        var id = String(voz.voice_id || "");
        if (id && !vistas[id]) { vistas[id] = true; unicas.push(voz); }
      });
      return unicas;
    });
  }
  function listarVozes(forcar) {
    if (!VIBE.env || !VIBE.env.isCEP) {
      return Promise.resolve([
        { voice_id: "ZhvtNfP4fmeLOJnPNYAk", name: "Minha voz padrão" },
        { voice_id: "dev-voz-2", name: "Voz documental (simulada)" },
        { voice_id: "dev-voz-3", name: "Voz energética (simulada)" }
      ]);
    }
    var apiKey = chave();
    if (!apiKey) { return rejeitar(erroComCodigo("SEM_KEY")); }
    if (!forcar && cacheVozes && Date.now() - cacheVozesEm < CACHE_VOZES_MS) {
      return Promise.resolve(cacheVozes.slice());
    }
    return listarVozesPagina(apiKey, "", []).then(function (vozes) {
      cacheVozes = vozes.slice();
      cacheVozesEm = Date.now();
      return vozes;
    });
  }
  function listarModelos() {
    if (!VIBE.env || !VIBE.env.isCEP) {
      return Promise.resolve(Object.keys(MODELOS).map(function (id) {
        return { model_id: id, name: MODELOS[id], nomeLeigo: MODELOS[id],
          can_do_text_to_speech: true };
      }));
    }
    var apiKey = chave();
    if (!apiKey) { return rejeitar(erroComCodigo("SEM_KEY")); }
    return requisitar({
      path: "/v1/models",
      headers: { "xi-api-key": apiKey },
      timeoutMs: TIMEOUT_LISTA_MS
    }).then(function (resposta) {
      return jsonDaResposta(resposta).filter(function (modelo) {
        return !!(modelo && modelo.can_do_text_to_speech && MODELOS[modelo.model_id]);
      }).map(function (modelo) {
        var copia = {}, k;
        for (k in modelo) { if (modelo.hasOwnProperty(k)) { copia[k] = modelo[k]; } }
        copia.nomeLeigo = MODELOS[modelo.model_id];
        return copia;
      });
    });
  }
  function montarPedido(job, modelo) {
    job = job || {};
    var modelId = String(job.modelId || modeloId(modelo) || "");
    var formato = formatoInfo(job.formato).id;
    var body = {
      text: String(job.texto || ""),
      model_id: modelId,
      voice_settings: mapearVoiceSettings(modelId, job.ajustes || {})
    };
    if (aceitaLanguageCode(modelId) && job.languageCode) {
      body.language_code = String(job.languageCode);
    }
    return {
      method: "POST",
      path: "/v1/text-to-speech/" + encodeURIComponent(String(job.voiceId || "")) +
        "?output_format=" + encodeURIComponent(formato),
      body: body
    };
  }
  function gerar(job) {
    job = job || {};
    var info = formatoInfo(job.formato);
    if (!String(job.texto || "").trim()) {
      return rejeitar(erroComCodigo("SEM_TEXTO", "Escreva o texto da narração."));
    }
    if (!VIBE.env || !VIBE.env.isCEP) {
      return Promise.resolve({ buffer: null, mock: true, formato: info.id,
        pcm: info.pcm, sampleRate: info.sampleRate, ext: info.ext });
    }
    var apiKey = chave();
    if (!apiKey) { return rejeitar(erroComCodigo("SEM_KEY")); }
    var pedido = montarPedido(job, job.modelo || { model_id: job.modelId });
    pedido.headers = {
      "xi-api-key": apiKey,
      "Accept": info.pcm ? "audio/pcm" : "audio/mpeg"
    };
    pedido.timeoutMs = TIMEOUT_GERAR_MS;
    return requisitar(pedido).then(function (resposta) {
      return { buffer: resposta.buffer, mock: false, formato: info.id,
        pcm: info.pcm, sampleRate: info.sampleRate, ext: info.ext };
    });
  }

  VIBE.eleven = {
    FORMATOS: FORMATOS,
    MODELOS: MODELOS,
    listarVozes: listarVozes,
    listarModelos: listarModelos,
    gerar: gerar,
    pcmParaWav: pcmParaWav,
    mapearVoiceSettings: mapearVoiceSettings,
    aceitaLanguageCode: aceitaLanguageCode,
    montarPedido: montarPedido,
    formatoInfo: formatoInfo,
    erroLeigo: erroLeigo
  };
})();
