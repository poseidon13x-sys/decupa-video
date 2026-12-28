// Cliente OpenRouter (vídeo assíncrono + chat visão + catálogos).
// `request` e `fs` são injetados (o CEP fornece via cep_node.require);
// transportNode(https) recebe o módulo https de fora pelo mesmo motivo.

(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.gen = VIBE.gen || {};
  var prompt = VIBE.gen.prompt;
  var BASE = "https://openrouter.ai/api/v1";

  function dataUrl(b64) {
    if (/^data:/.test(String(b64))) { return b64; }
    return "data:image/png;base64," + b64;
  }

  // O `request` do Node só aceita bytes latin1 em cabeçalho: qualquer ponto de
  // código acima de U+00FF derruba a requisição INTEIRA antes de ela sair
  // ("Invalid character in header content"), e o erro chega ao editor
  // disfarçado de problema de chave. Nossos rótulos são escritos em português,
  // então travessão, aspas curvas e reticências entram sem ninguém notar.
  // Acento comum (ç, ã, é) cabe em latin1 e passa intacto — só o que não cabe
  // é rebaixado para o equivalente ASCII, e o resto sai fora.
  var ASCII_EQUIVALENTE = {
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-",
    "‘": "'", "’": "'", "‚": "'", "‛": "'",
    "“": "\"", "”": "\"", "„": "\"", "‟": "\"",
    "…": "...", "•": "*", "·": "-", "→": "->", " ": " "
  };

  function cabecalhoSeguro(valor) {
    var texto = String(valor == null ? "" : valor);
    var saida = "";
    var i, ch;
    for (i = 0; i < texto.length; i += 1) {
      ch = texto.charAt(i);
      if (ch.charCodeAt(0) <= 0xff) { saida += ch; }
      else if (Object.prototype.hasOwnProperty.call(ASCII_EQUIVALENTE, ch)) { saida += ASCII_EQUIVALENTE[ch]; }
    }
    return saida;
  }

  function amostrasConteudo(framesIn, framesOut) {
    var conteudo = [{
      type: "text",
      text: "Read these samples in chronological order. Infer motion from the progression inside each take; do not treat them as six unrelated stills."
    }];
    function adicionar(rotulo, frames) {
      var indice;
      for (indice = 0; indice < frames.length; indice++) {
        conteudo.push({ type: "text", text: rotulo + " motion sample " + (indice + 1) + "/" + frames.length });
        conteudo.push({ type: "image_url", image_url: { url: dataUrl(frames[indice]) } });
      }
    }
    adicionar("TAKE A", framesIn);
    adicionar("TAKE B", framesOut);
    return conteudo;
  }

  function opcoesSegurasVeo(modelo, modeloMeta, negativePrompt) {
    var permitidos;
    var parametros = {};
    if (!/^google\/veo/i.test(String(modelo || ""))) { return null; }
    permitidos = modeloMeta && modeloMeta.allowed_passthrough_parameters || [];
    if (negativePrompt && permitidos.indexOf("negativePrompt") >= 0) {
      parametros.negativePrompt = negativePrompt;
    }
    // NAO enviar enhancePrompt: false — a Vertex recusa a geracao inteira com
    // "Veo 3 prompt enhancement cannot be disabled" (vivido 06/08), mesmo com o
    // catalogo listando enhancePrompt como passthrough permitido.
    if (!Object.keys(parametros).length) { return null; }
    return { options: { "google-vertex": { parameters: parametros } } };
  }

  function criarCliente(opcoes) {
    opcoes = opcoes || {};
    var apiKey = opcoes.apiKey;
    var req = opcoes.request;
    var fs = opcoes.fs;
    if (!req) { throw new Error("criarCliente exige um transport (request)."); }

    function chamar(opts) {
      var requisicao = {};
      var cabecalhos = {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://decupa.video",
        "X-Title": "DECUPA.VIDEO - Transicao IA"
      };
      var k;
      opts = opts || {};
      for (k in opts) {
        if (opts.hasOwnProperty(k) && k !== "headers") { requisicao[k] = opts[k]; }
      }
      for (k in (opts.headers || {})) {
        if (opts.headers.hasOwnProperty(k)) { cabecalhos[k] = opts.headers[k]; }
      }
      for (k in cabecalhos) {
        if (cabecalhos.hasOwnProperty(k)) { cabecalhos[k] = cabecalhoSeguro(cabecalhos[k]); }
      }
      requisicao.headers = cabecalhos;
      return Promise.resolve().then(function () { return req(requisicao); }).then(function (r) {
        var jsonErro;
        var msg;
        var err;
        if (r.status >= 400) {
          jsonErro = r.json && r.json.error;
          msg = jsonErro && jsonErro.message || jsonErro || "HTTP " + r.status;
          err = new Error("OpenRouter: " + msg);
          err.status = r.status;
          throw err;
        }
        return r;
      });
    }

    return {
      listarModelosVideo: function () {
        return chamar({ method: "GET", url: BASE + "/videos/models" }).then(function (r) {
          return r.json.data || [];
        });
      },

      listarModelosVisao: function () {
        return chamar({ method: "GET", url: BASE + "/models" }).then(function (r) {
          return (r.json.data || []).filter(function (m) {
            var arq = m.architecture || {};
            var entra = arq.input_modalities || [];
            var sai = arq.output_modalities || [];
            return entra.indexOf("image") >= 0 && sai.indexOf("text") >= 0;
          });
        });
      },

      promptAutomatico: function (dados) {
        dados = dados || {};
        var framesIn = dados.framesInB64 && dados.framesInB64.length ? dados.framesInB64 : [dados.pngInB64].filter(Boolean);
        var framesOut = dados.framesOutB64 && dados.framesOutB64.length ? dados.framesOutB64 : [dados.pngOutB64].filter(Boolean);
        var sistema;
        if (!framesIn.length || !framesOut.length) {
          return Promise.reject(new Error("O prompt automatico exige amostras dos dois takes."));
        }
        sistema = dados.instrucao || prompt.instrucaoDiretor({
          modeloVideo: dados.modeloVideo,
          duracao: dados.duracao,
          aspecto: dados.aspecto,
          preferencias: dados.preferencias
        });
        return chamar({
          method: "POST",
          url: BASE + "/chat/completions",
          body: {
            model: dados.modelo,
            messages: [
              { role: "system", content: sistema },
              { role: "user", content: amostrasConteudo(framesIn, framesOut) }
            ],
            max_tokens: 1600
          }
        }).then(function (r) {
          var escolha = r.json.choices && r.json.choices[0];
          var mensagem = escolha && escolha.message;
          var bruto = String(mensagem && mensagem.content || "").replace(/^\s+|\s+$/g, "");
          var plano = prompt.normalizarPlano(bruto, {
            modeloVideo: dados.modeloVideo,
            duracao: dados.duracao,
            aspecto: dados.aspecto
          });
          var escolhido = prompt.selecionarCandidato(plano, "auto");
          return {
            plano: plano,
            candidatos: plano.candidates,
            escolhido: escolhido,
            prompt: escolhido.prompt,
            usage: r.json.usage || {}
          };
        });
      },

      criarVideo: function (dados) {
        dados = dados || {};
        var frames = new Array();
        var body;
        var provider;
        if (dados.pngInB64) {
          frames.push({ type: "image_url", image_url: { url: dataUrl(dados.pngInB64) }, frame_type: "first_frame" });
        }
        if (dados.pngOutB64) {
          frames.push({ type: "image_url", image_url: { url: dataUrl(dados.pngOutB64) }, frame_type: "last_frame" });
        }
        body = {
          model: dados.modelo,
          prompt: dados.prompt,
          generate_audio: false
        };
        if (frames.length) { body.frame_images = frames; }
        if (dados.duracao) { body.duration = dados.duracao; }
        if (dados.resolucao) { body.resolution = dados.resolucao; }
        if (dados.aspecto) { body.aspect_ratio = dados.aspecto; }
        provider = opcoesSegurasVeo(dados.modelo, dados.modeloMeta, dados.negativePrompt);
        if (provider) { body.provider = provider; }
        return chamar({ method: "POST", url: BASE + "/videos", body: body }).then(function (r) {
          return r.json;
        });
      },

      consultarVideo: function (id) {
        return chamar({ method: "GET", url: BASE + "/videos/" + id }).then(function (r) {
          return r.json;
        });
      },

      baixarVideo: function (url, destino) {
        if (!fs) { return Promise.reject(new Error("baixarVideo exige fs injetado no criarCliente.")); }
        return chamar({ method: "GET", url: url, binario: true }).then(function (r) {
          var pasta = destino.replace(/[\\/][^\\/]*$/, "");
          if (pasta && pasta !== destino) { fs.mkdirSync(pasta, { recursive: true }); }
          fs.writeFileSync(destino, r.buffer);
          return destino;
        });
      }
    };
  }

  // Transport real: https do Node (injetado), segue até 5 redirects, junta corpo.
  function transportNode(https) {
    return function requisitar(opcoes, pulos) {
      opcoes = opcoes || {};
      pulos = pulos || 0;
      return new Promise(function (resolve, reject) {
        var method = opcoes.method;
        var url = opcoes.url;
        var headers = opcoes.headers;
        var body = opcoes.body;
        var binario = opcoes.binario;
        var dados = body ? JSON.stringify(body) : null;
        var cabecalhos = {};
        var k;
        var r;
        for (k in (headers || {})) {
          if (headers.hasOwnProperty(k)) { cabecalhos[k] = headers[k]; }
        }
        if (dados) { cabecalhos["Content-Length"] = Buffer.byteLength(dados); }
        r = https.request(url, {
          method: method || "GET",
          headers: cabecalhos
        }, function (res) {
          var pedacos;
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && pulos < 5) {
            res.resume();
            resolve(requisitar({
              method: "GET",
              url: res.headers.location,
              headers: binario ? {} : headers,
              binario: binario
            }, pulos + 1));
            return;
          }
          pedacos = [];
          res.on("data", function (p) { pedacos.push(p); });
          res.on("end", function () {
            var buffer = Buffer.concat(pedacos);
            var json = null;
            if (!binario) {
              try { json = JSON.parse(buffer.toString("utf8")); } catch (eJson) { json = null; }
            }
            resolve({ status: res.statusCode, json: json, buffer: buffer });
          });
        });
        r.on("error", reject);
        r.setTimeout(120000, function () { r.destroy(new Error("timeout de rede (120s)")); });
        if (dados) { r.write(dados); }
        r.end();
      });
    };
  }

  VIBE.gen.api = {
    criarCliente: criarCliente,
    transportNode: transportNode
  };
})();
