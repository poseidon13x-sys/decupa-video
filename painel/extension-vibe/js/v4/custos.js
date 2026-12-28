/* DECUPA.VIDEO v4 — custos.js
   Livro-razão append-only de chamadas de IA. Falha de telemetria nunca derruba
   a ferramenta que fez a chamada. IIFE ES5, sem DOM e testável em Node. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function avisar(e) {
    try { if (console && console.warn) { console.warn("Custos de IA: " + String((e && e.message) || e || "falha")); } }
    catch (ignorado) {}
  }

  function dois(n) { return n < 10 ? "0" + n : String(n); }

  function isoLocal(data) {
    data = data || new Date();
    return data.getFullYear() + "-" + dois(data.getMonth() + 1) + "-" + dois(data.getDate()) +
      "T" + dois(data.getHours()) + ":" + dois(data.getMinutes()) + ":" + dois(data.getSeconds());
  }

  function caminhoRazao() {
    var raiz = VIBE.config && VIBE.config.PROJECT;
    return raiz ? String(raiz).replace(/[\\\/]+$/, "") + "/custos.jsonl" : null;
  }

  function ambienteReal() {
    return !!(VIBE.env && VIBE.env.isCEP && VIBE.env.fs && VIBE.env.fs.appendFileSync);
  }

  function nomeProjeto() {
    try {
      if (!VIBE.ponte || !VIBE.ponte.projetoInfo) { return Promise.resolve("?"); }
      return Promise.resolve(VIBE.ponte.projetoInfo()).then(function (info) {
        return info && info.nome ? String(info.nome) : "?";
      }, function () { return "?"; });
    } catch (e) { return Promise.resolve("?"); }
  }

  function montarRegistro(entrada, projeto) {
    entrada = entrada || {};
    var valor = Number(entrada.valor);
    if (!isFinite(valor)) { throw new Error("valor de custo inválido"); }
    var saida = {};
    for (var k in entrada) {
      if (entrada.hasOwnProperty(k) && k !== "ts" && k !== "projeto" && entrada[k] !== undefined) {
        saida[k] = entrada[k];
      }
    }
    saida.ts = isoLocal(new Date());
    saida.projeto = projeto || "?";
    saida.ferramenta = String(entrada.ferramenta || "?");
    saida.modelo = String(entrada.modelo || "?");
    saida.unidade = String(entrada.unidade || "usd");
    saida.valor = valor;
    saida.estimado = !!entrada.estimado;
    return saida;
  }

  function jaRegistrado(caminho, chave) {
    var fs = VIBE.env && VIBE.env.fs, parsed, i;
    chave = String(chave || "");
    if (!chave || !fs || !fs.existsSync || !fs.readFileSync || !fs.existsSync(caminho)) {
      return false;
    }
    parsed = parseLinhas(fs.readFileSync(caminho, "utf8"));
    for (i = 0; i < parsed.entradas.length; i++) {
      if (String(parsed.entradas[i].idempotencyKey || "") === chave) { return true; }
    }
    return false;
  }

  function registrar(entrada) {
    try {
      if (!ambienteReal()) {
        avisar("modo navegador: registro simulado, nada foi gravado");
        return Promise.resolve(false);
      }
      var dono = entrada && entrada.projeto ?
        Promise.resolve(String(entrada.projeto)) : nomeProjeto();
      return dono.then(function (projeto) {
        try {
          var caminho = caminhoRazao();
          if (!caminho) { throw new Error("raiz do projeto indisponível"); }
          if (jaRegistrado(caminho, entrada && entrada.idempotencyKey)) { return true; }
          var registro = montarRegistro(entrada, projeto);
          VIBE.env.fs.appendFileSync(caminho, JSON.stringify(registro) + "\n", "utf8");
          return true;
        } catch (e) { avisar(e); return false; }
      }, function (e) { avisar(e); return false; });
    } catch (e) { avisar(e); return Promise.resolve(false); }
  }

  function parseLinhas(texto) {
    var entradas = [], corrompidas = 0;
    String(texto || "").split(/\r?\n/).forEach(function (linha) {
      if (!String(linha).replace(/^\s+|\s+$/g, "")) { return; }
      try {
        var item = JSON.parse(linha);
        if (!item || typeof item !== "object" || Object.prototype.toString.call(item) === "[object Array]") {
          throw new Error("linha não é objeto");
        }
        entradas.push(item);
      } catch (e) { corrompidas++; }
    });
    return { entradas: entradas, corrompidas: corrompidas };
  }

  function instante(valor) {
    if (valor instanceof Date) { return valor.getTime(); }
    if (typeof valor === "number") { return valor; }
    var n = Date.parse(String(valor || ""));
    return isFinite(n) ? n : NaN;
  }

  function filtrar(entradas, filtro) {
    filtro = filtro || {};
    var periodo = filtro.periodo || "30d";
    var agora = instante(filtro.agora == null ? Date.now() : filtro.agora);
    if (!isFinite(agora)) { agora = Date.now(); }
    var dias = periodo === "7d" ? 7 : (periodo === "30d" ? 30 : null);
    var inicio = dias == null ? null : agora - dias * 24 * 60 * 60 * 1000;
    var projeto = filtro.projeto == null ? null : String(filtro.projeto);
    return (entradas || []).filter(function (entrada) {
      if (projeto !== null && String(entrada.projeto || "?") !== projeto) { return false; }
      if (inicio !== null) {
        var ts = instante(entrada.ts);
        if (!isFinite(ts) || ts < inicio || ts > agora) { return false; }
      }
      return true;
    }).sort(function (a, b) { return instante(b.ts) - instante(a.ts); });
  }

  function fixture() {
    var agora = Date.now(), hora = 60 * 60 * 1000;
    var itens = [
      { ferramenta: "transicao_ia", modelo: "veo-3.1-lite", unidade: "usd", valor: 4.32 },
      { ferramenta: "diretor", modelo: "deepseek-v4-flash", unidade: "usd", valor: 1.87 },
      { ferramenta: "visao", modelo: "gemini-flash", unidade: "usd", valor: 0.65 },
      { ferramenta: "prompt_automatico", modelo: "gemini-flash", unidade: "usd", valor: 0.21 },
      { ferramenta: "narrativa", modelo: "qwen3", unidade: "usd", valor: 0.37 }
    ];
    itens.forEach(function (item, i) {
      item.ts = isoLocal(new Date(agora - (i + 1) * hora));
      item.projeto = "casamento"; item.estimado = false;
    });
    for (var j = 0; j < 14; j++) {
      itens.push({ ts: isoLocal(new Date(agora - (j + 1) * 2 * hora)),
        projeto: "casamento", ferramenta: "narracao", modelo: "eleven-v3",
        unidade: "chars", valor: j === 13 ? 1340 : 1300,
        detalhe: "narração", estimado: false });
    }
    return itens;
  }

  function ler(filtro) {
    try {
      if (!ambienteReal()) {
        return { entradas: filtrar(fixture(), filtro), corrompidas: 0, mock: true };
      }
      var caminho = caminhoRazao(), fs = VIBE.env.fs;
      if (!caminho || !fs.existsSync(caminho)) {
        return { entradas: [], corrompidas: 0, mock: false };
      }
      var parsed = parseLinhas(fs.readFileSync(caminho, "utf8"));
      return { entradas: filtrar(parsed.entradas, filtro), corrompidas: parsed.corrompidas, mock: false };
    } catch (e) {
      avisar(e);
      return { entradas: [], corrompidas: 0, mock: false };
    }
  }

  function agregar(entradas) {
    var saida = { totalUsd: 0, totalChars: 0, chamadas: 0,
      chamadasUsd: 0, chamadasChars: 0, porFerramenta: {} };
    (entradas || []).forEach(function (entrada) {
      var valor = Number(entrada.valor), unidade = String(entrada.unidade || "");
      var ferramenta = String(entrada.ferramenta || "?");
      if (!isFinite(valor)) { return; }
      if (!saida.porFerramenta[ferramenta]) {
        saida.porFerramenta[ferramenta] = { usd: 0, chars: 0, chamadas: 0 };
      }
      saida.chamadas++;
      saida.porFerramenta[ferramenta].chamadas++;
      if (unidade === "usd") {
        saida.totalUsd += valor; saida.chamadasUsd++;
        saida.porFerramenta[ferramenta].usd += valor;
      } else if (unidade === "chars") {
        saida.totalChars += valor; saida.chamadasChars++;
        saida.porFerramenta[ferramenta].chars += valor;
      }
    });
    return saida;
  }

  function formatarUsd(valor, detalhado) {
    var n = Number(valor) || 0;
    var casas = detalhado && n !== 0 && Math.abs(n) < 0.01 ? 4 : 2;
    return "US$ " + n.toFixed(casas).replace(".", ",");
  }

  function formatarInteiro(valor) {
    return String(Math.round(Number(valor) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  VIBE.custos = {
    registrar: registrar,
    ler: ler,
    agregar: agregar,
    formatarUsd: formatarUsd,
    formatarInteiro: formatarInteiro,
    _parseLinhas: parseLinhas,
    _filtrar: filtrar,
    _isoLocal: isoLocal
  };
})();
