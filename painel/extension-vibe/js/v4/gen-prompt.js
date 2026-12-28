(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.gen = VIBE.gen || {};

  // Diretor de prompts de transicao: contrato estruturado, perfis por engine e
  // validacao local. Este modulo e puro para poder ser testado fora do CEP.

  var ESTILOS_PROMPT = ["match_move", "creative_travel", "higgsfield_energy"];

  var ROTULOS_ESTILO = {
    match_move: "Match move",
    creative_travel: "Travel criativo",
    higgsfield_energy: "Energia Higgsfield"
  };

  var MOVIMENTO = /\b(camera|tracking|dolly|push(?:es)?|pull(?:s)?|travel(?:s|ing)?|flies|flying|races|rushes|launches|accelerates|orbits|cranes|whip|fpv|hyperlapse|banks|dives|threads|passes)\b/i;
  var ROTA_FISICA = /\b(through|behind|between|around|along|across|into|inside|doorway|opening|aisle|foreground|occlusion|tunnel|window|arch|object|subject|parallax)\b/i;
  var CHEGADA = /\b(emerges|arrives|lands|landing|settles|resolves|decelerates|brakes|eases|closing composition|final composition|precise stop)\b/i;
  var PROIBIDOS = /\b(fade(?:s|d|ing)?|cross[ -]?fade(?:s|d|ing)?|cross[ -]?dissolve(?:s|d|ing)?|dissolve(?:s|d|ing)?|glitch(?:es|ed|ing)?|digital glitch(?:es|ed|ing)?|morph(?:s|ed|ing)?|hard cuts?)\b/i;
  var PENALIDADE_SINAL_AUSENTE = 15;

  function perfilDoModelo(modelo) {
    if (modelo === undefined) { modelo = ""; }
    var id = String(modelo).toLowerCase();
    if (/kling|kwaivgi/.test(id)) { return { familia: "kling", minPalavras: 30, maxPalavras: 75, linguagem: "literal, compact, one dominant camera move" }; }
    if (/veo|google/.test(id)) { return { familia: "veo", minPalavras: 35, maxPalavras: 115, linguagem: "cinematic temporal direction with explicit path and landing" }; }
    if (/seedance|bytedance/.test(id)) { return { familia: "seedance", minPalavras: 35, maxPalavras: 100, linguagem: "clear temporal beats, spatial continuity and controlled speed changes" }; }
    if (/hailuo|minimax/.test(id)) { return { familia: "hailuo", minPalavras: 30, maxPalavras: 80, linguagem: "concise camera choreography with stable subjects" }; }
    if (/wan|alibaba/.test(id)) { return { familia: "wan", minPalavras: 30, maxPalavras: 90, linguagem: "direct motion, physical bridge and geometry preservation" }; }
    return { familia: "generic", minPalavras: 30, maxPalavras: 95, linguagem: "precise continuous camera choreography" };
  }

  function instrucaoDiretor(opcoes) {
    opcoes = opcoes || {};
    var modeloVideo = opcoes.modeloVideo === undefined ? "" : opcoes.modeloVideo;
    var duracao = opcoes.duracao === undefined ? 4 : opcoes.duracao;
    var aspecto = opcoes.aspecto === undefined ? "" : opcoes.aspecto;
    var preferencias = opcoes.preferencias === undefined ? "" : opcoes.preferencias;
    var perfil = perfilDoModelo(modeloVideo);
    return [
      "You are a senior AI video transition director and camera choreographer.",
      "Analyze the chronological samples from TAKE A and TAKE B to infer subject motion, camera direction, depth, foreground occluders, openings, vanishing points, and the strongest visual bridge.",
      "Design for " + (duracao || 4) + " seconds" + (aspecto ? " at " + aspecto : "") + ", optimized for the " + perfil.familia + " video engine.",
      "Each final English prompt must use " + perfil.minPalavras + "-" + perfil.maxPalavras + " words and be " + perfil.linguagem + ".",
      "Create exactly three genuinely different candidates, one for each style: match_move, creative_travel, and higgsfield_energy.",
      "match_move should preserve direction, speed, scale, pose, or composition using a natural wipe or motivated occlusion.",
      "creative_travel should connect both locations with a believable spatial path: traveling through or behind an object, doorway, window, crowd, tunnel, foreground shape, or another visible passage.",
      "higgsfield_energy should use one controlled high-energy move such as FPV flight, hyperlapse, crash zoom, whip travel, orbit, crane, bullet-time arc, or rapid dolly, only when the scene geometry supports it.",
      "Every candidate needs one continuous take, one dominant physical camera path, an explicit launch, route, bridge or full-lens occlusion, emergence, deceleration, and an exact landing on the closing composition.",
      "Describe motion and temporal choreography; the supplied frames already define appearance. Preserve people, faces, text, lighting logic, geometry, and travel direction.",
      "Never use or propose fade, cross-dissolve, dissolve, crossfade, glitch, digital interference, a generic morph, a hard cut, or an unexplained scene replacement.",
      preferencias ? "Local editor feedback history: " + preferencias + ". Use it only as a soft taste signal; current-shot feasibility remains more important and all three styles are still required." : "",
      "Do not mention TAKE A, TAKE B, frame, image, reference, or prompt in candidate prompts.",
      "Return valid JSON only, with no markdown and this exact shape:",
      "{\"analysis\":{\"take_a_motion\":\"...\",\"take_b_motion\":\"...\",\"visual_bridge\":\"...\",\"continuity_risks\":[\"...\"]},\"candidates\":[{\"style\":\"match_move\",\"family\":\"natural_wipe\",\"title\":\"...\",\"prompt\":\"...\",\"negative_prompt\":\"...\",\"score\":0,\"reason\":\"...\"},{\"style\":\"creative_travel\",\"family\":\"through_object\",\"title\":\"...\",\"prompt\":\"...\",\"negative_prompt\":\"...\",\"score\":0,\"reason\":\"...\"},{\"style\":\"higgsfield_energy\",\"family\":\"fpv_hyperlapse\",\"title\":\"...\",\"prompt\":\"...\",\"negative_prompt\":\"...\",\"score\":0,\"reason\":\"...\"}]}",
      "score is an integer from 0 to 100 based on feasibility for the observed material, physical continuity, clarity, and likelihood of landing exactly on the final composition."
    ].join(" ");
  }

  function contarPalavras(texto) {
    return String(texto || "").trim().split(/\s+/).filter(Boolean).length;
  }

  function extrairJson(bruto) {
    var texto, inicio, fim;
    if (bruto && typeof bruto === "object") { return bruto; }
    texto = String(bruto || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try {
      return JSON.parse(texto);
    } catch (erro) {
      inicio = texto.indexOf("{");
      fim = texto.lastIndexOf("}");
      if (inicio >= 0 && fim > inicio) {
        try { return JSON.parse(texto.slice(inicio, fim + 1)); } catch (erroJson) {}
      }
      throw new Error("O diretor nao devolveu JSON valido. Tente novamente ou troque o modelo de visao.");
    }
  }

  function validarCandidato(candidato, perfil) {
    var prompt, palavras;
    if (perfil === undefined) { perfil = perfilDoModelo(""); }
    if (!candidato || ESTILOS_PROMPT.indexOf(candidato.style) < 0) { throw new Error("Candidato sem estilo valido."); }
    prompt = String(candidato.prompt || "").trim();
    if (PROIBIDOS.test(prompt)) { throw new Error("O candidato " + candidato.style + " usa fade, dissolve, glitch, morph ou hard cut."); }
    // Movimento, rota e chegada sao requisitos semanticos, mas nao podem depender
    // de um dicionario fechado: uma resposta valida pode descreve-los com sinonimos.
    // Ausencias lexicais reduzem a qualidade em pontuar(), sem derrubar o plano todo.
    palavras = contarPalavras(prompt);
    if (palavras < Math.max(22, perfil.minPalavras - 8)) { throw new Error("O candidato " + candidato.style + " e generico ou curto demais."); }
    if (palavras > perfil.maxPalavras + 15) { throw new Error("O candidato " + candidato.style + " excede o limite do modelo."); }
    if (!String(candidato.reason || "").trim()) { throw new Error("O candidato " + candidato.style + " nao explica por que funciona."); }
    return true;
  }

  function pontuar(candidato, perfil) {
    var prompt = String(candidato.prompt || "");
    var pontos = Number(candidato.score);
    var palavras;
    if (!isFinite(pontos)) { pontos = 50; }
    pontos = Math.max(0, Math.min(100, pontos));
    if (/continuous one[ -]?take/i.test(prompt)) { pontos += 3; }
    if (MOVIMENTO.test(prompt)) { pontos += 3; } else { pontos -= PENALIDADE_SINAL_AUSENTE; }
    if (ROTA_FISICA.test(prompt)) { pontos += 3; } else { pontos -= PENALIDADE_SINAL_AUSENTE; }
    if (/occlusion|fills? the lens|foreground|parallax/i.test(prompt)) { pontos += 2; }
    if (CHEGADA.test(prompt)) { pontos += 3; } else { pontos -= PENALIDADE_SINAL_AUSENTE; }
    if (/exact|precisely|matching speed|same height|uninterrupted/i.test(prompt)) { pontos += 2; }
    palavras = contarPalavras(prompt);
    if (palavras > perfil.maxPalavras) { pontos -= 4; }
    return Math.round(Math.max(0, Math.min(100, pontos)));
  }

  function normalizarPlano(bruto, contexto) {
    var plano, perfil, estilos, i, estilo, candidates, analysis, riscos;
    contexto = contexto || {};
    plano = extrairJson(bruto);
    if (!Array.isArray(plano.candidates) || plano.candidates.length !== 3) {
      throw new Error("O diretor precisa devolver exatamente 3 candidatos.");
    }
    perfil = perfilDoModelo(contexto.modeloVideo);
    estilos = plano.candidates.map(function (candidato) { return candidato && candidato.style; });
    for (i = 0; i < ESTILOS_PROMPT.length; i += 1) {
      estilo = ESTILOS_PROMPT[i];
      if (estilos.filter(function (item) { return item === estilo; }).length !== 1) {
        throw new Error("Falta exatamente um candidato " + estilo + ".");
      }
    }
    candidates = plano.candidates.map(function (candidato) {
      var copia = {};
      var k;
      validarCandidato(candidato, perfil);
      for (k in candidato) {
        if (Object.prototype.hasOwnProperty.call(candidato, k)) { copia[k] = candidato[k]; }
      }
      copia.title = String(candidato.title || ROTULOS_ESTILO[candidato.style]);
      copia.prompt = String(candidato.prompt).trim();
      copia.negative_prompt = String(candidato.negative_prompt || "").trim();
      copia.reason = String(candidato.reason).trim();
      copia.score = Math.round(Math.max(0, Math.min(100, Number(candidato.score) || 0)));
      copia.quality_score = pontuar(candidato, perfil);
      return copia;
    });
    analysis = plano.analysis || {};
    riscos = Array.isArray(analysis.continuity_risks) ? analysis.continuity_risks.map(String) : [];
    return {
      analysis: {
        take_a_motion: String(analysis.take_a_motion || ""),
        take_b_motion: String(analysis.take_b_motion || ""),
        visual_bridge: String(analysis.visual_bridge || ""),
        continuity_risks: riscos
      },
      candidates: candidates,
      profile: perfil.familia
    };
  }

  function selecionarCandidato(plano, preferencia) {
    var candidatos = plano && plano.candidates ? plano.candidates : [];
    var i, escolhido, ordenados;
    if (preferencia === undefined) { preferencia = "auto"; }
    if (!candidatos.length) { throw new Error("Nao ha candidatos de prompt."); }
    if (preferencia !== "auto") {
      for (i = 0; i < candidatos.length; i += 1) {
        if (candidatos[i].style === preferencia) { escolhido = candidatos[i]; break; }
      }
      if (escolhido) { return escolhido; }
    }
    ordenados = candidatos.slice();
    ordenados.sort(function (a, b) { return (b.quality_score || 0) - (a.quality_score || 0); });
    return ordenados[0];
  }

  function resumirFeedback(jobs) {
    var contagem = {
      match_move: { gostei: 0, nao: 0, saldo: 0 },
      creative_travel: { gostei: 0, nao: 0, saldo: 0 },
      higgsfield_energy: { gostei: 0, nao: 0, saldo: 0 }
    };
    var total = 0;
    var i, job, estilo, ordenados, k, favorita, partes, dados;
    jobs = jobs || [];
    for (i = 0; i < jobs.length; i += 1) {
      job = jobs[i];
      if (!job || !contagem[job.promptEstilo] || !job.feedback) { continue; }
      if (job.feedback === "gostei") {
        contagem[job.promptEstilo].gostei += 1;
        contagem[job.promptEstilo].saldo += 1;
        total += 1;
      }
      if (job.feedback === "nao_gostei") {
        contagem[job.promptEstilo].nao += 1;
        contagem[job.promptEstilo].saldo -= 1;
        total += 1;
      }
    }
    if (total < 2) { return { favorita: null, contexto: "" }; }
    ordenados = [];
    for (k in contagem) {
      if (Object.prototype.hasOwnProperty.call(contagem, k)) { ordenados.push([k, contagem[k]]); }
    }
    ordenados.sort(function (a, b) { return b[1].saldo - a[1].saldo; });
    favorita = ordenados[0][1].saldo > 0 ? ordenados[0][0] : null;
    partes = [];
    for (i = 0; i < ordenados.length; i += 1) {
      estilo = ordenados[i][0];
      dados = ordenados[i][1];
      if (dados.gostei || dados.nao) {
        partes.push(estilo + ": " + dados.gostei + " liked, " + dados.nao + " disliked");
      }
    }
    return { favorita: favorita, contexto: partes.join("; ") };
  }

  function selecionarComPreferencia(plano, favorita, margem) {
    var melhor, preferido;
    if (margem === undefined) { margem = 7; }
    melhor = selecionarCandidato(plano, "auto");
    if (!favorita) { return melhor; }
    preferido = selecionarCandidato(plano, favorita);
    // Aprende o gosto sem forcar uma tecnica ruim para a geometria deste corte.
    return preferido.quality_score >= melhor.quality_score - margem ? preferido : melhor;
  }

  function hashFNV(texto) {
    var hash = 0x811c9dc5;
    var i;
    for (i = 0; i < texto.length; i += 1) {
      hash ^= texto.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  function chaveDosFrames(slotIn, slotOut) {
    function limpar(slot) {
      return {
        png: String(slot && slot.png || ""),
        ticks: String(slot && slot.ticks || ""),
        amostras: slot && Array.isArray(slot.amostras) ? slot.amostras.map(String) : [],
        amostraTicks: slot && Array.isArray(slot.amostraTicks) ? slot.amostraTicks.map(String) : []
      };
    }
    return "frames-" + hashFNV(JSON.stringify([limpar(slotIn), limpar(slotOut)]));
  }

  function derivarAspecto(largura, altura, suportados) {
    var alvo, melhor, distancia, i, aspecto, partes, atual, d;
    if (suportados === undefined) { suportados = []; }
    if (!(Number(largura) > 0) || !(Number(altura) > 0) || !Array.isArray(suportados) || !suportados.length) { return null; }
    alvo = Number(largura) / Number(altura);
    melhor = null;
    distancia = Infinity;
    for (i = 0; i < suportados.length; i += 1) {
      aspecto = suportados[i];
      partes = String(aspecto).split(":").map(Number);
      if (!(partes[0] > 0) || !(partes[1] > 0)) { continue; }
      atual = partes[0] / partes[1];
      d = Math.abs(Math.log(atual / alvo));
      if (d < distancia) { distancia = d; melhor = aspecto; }
    }
    return melhor;
  }

  VIBE.gen.prompt = {
    ESTILOS_PROMPT: ESTILOS_PROMPT,
    ROTULOS_ESTILO: ROTULOS_ESTILO,
    perfilDoModelo: perfilDoModelo,
    instrucaoDiretor: instrucaoDiretor,
    validarCandidato: validarCandidato,
    normalizarPlano: normalizarPlano,
    selecionarCandidato: selecionarCandidato,
    resumirFeedback: resumirFeedback,
    selecionarComPreferencia: selecionarComPreferencia,
    chaveDosFrames: chaveDosFrames,
    derivarAspecto: derivarAspecto
  };
})();
