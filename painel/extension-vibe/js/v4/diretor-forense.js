/* DECUPA.VIDEO v4 — diretor-forense.js
   Caixa-preta mínima do Diretor IA (Fase 1.5A do plano de unificação).
   Grava pedido → resposta → plano → decisão em JSONL rotativo na pasta de
   trabalho do projeto (analise/diretor-forense.jsonl, mesma casa e teto do
   painel.log), com fingerprints determinísticos do estado que gerou o plano.

   Regras de segurança (contrato da fase):
   - NUNCA altera o comportamento do Diretor: nenhuma função daqui lança;
     toda falha vira retorno false/null e o erro original segue intacto.
   - NUNCA grava segredo: chaves com cara de credencial são descartadas e
     strings longas são cortadas.
   - Fingerprint é hash FNV-1a de uma forma canônica (chaves ordenadas,
     arrays na ordem) — mesmo estado, mesmo hash; estado mudou, hash muda. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var TETO_PADRAO = 1024 * 1024;          // ~1 MB, igual ao painel.log
  var LIMITE_STRING = 400;                 // corte leigo pra não vazar prompt inteiro
  var PADRAO_SEGREDO = /key|token|secret|senha|password|authorization|bearer|credencial/i;
  var _contadorOp = 0;

  function fnv1a(texto) {
    texto = String(texto == null ? "" : texto);
    var h = 0x811c9dc5, i;
    for (i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    var hex = h.toString(16);
    while (hex.length < 8) { hex = "0" + hex; }
    return hex;
  }

  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }

  // Forma canônica determinística: objetos com chaves ordenadas; arrays na
  // ordem original (a ordem dos takes/markers é significado, não ruído).
  function canonico(v) {
    var i, k, chaves, partes;
    if (v == null) { return "~"; }
    if (typeof v === "number") { return isFinite(v) ? String(v) : "~"; }
    if (typeof v === "boolean") { return v ? "1" : "0"; }
    if (typeof v === "string") { return JSON.stringify(v); }
    if (ehLista(v)) {
      partes = [];
      for (i = 0; i < v.length; i++) { partes.push(canonico(v[i])); }
      return "[" + partes.join(",") + "]";
    }
    if (typeof v === "object") {
      chaves = [];
      for (k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) { chaves.push(k); } }
      chaves.sort();
      partes = [];
      for (i = 0; i < chaves.length; i++) {
        partes.push(JSON.stringify(chaves[i]) + ":" + canonico(v[chaves[i]]));
      }
      return "{" + partes.join(",") + "}";
    }
    return "~";
  }

  function fingerprintDe(dados) { return fnv1a(canonico(dados)); }

  function fingerprints(estado) {
    estado = estado || {};
    return {
      sequenceFingerprint: fingerprintDe(estado.sequence || null),
      takesFingerprint: fingerprintDe(estado.takes || null),
      markersFingerprint: fingerprintDe(estado.markers || null),
      musicFingerprint: fingerprintDe(estado.music || null)
    };
  }

  function numeroOuNulo(v) {
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function caminhoSeguro(v) {
    return v == null ? null : String(v).replace(/\\/g, "/");
  }
  function cortesNumericos(brutos) {
    if (!ehLista(brutos)) { return []; }
    var out = [], i, t;
    for (i = 0; i < brutos.length; i++) {
      t = Number(brutos[i]);
      if (isFinite(t) && t >= 0) { out.push(Math.round(t * 1000) / 1000); }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  // Monta as entradas canônicas dos fingerprints a partir do estado do painel.
  // Conceitos NUNCA são somados como equivalentes: markers ficam em markers,
  // música em música, manifests de decupagem em takes.
  // Base ÚNICA: mem.camadas completo — o rascunho (persistir) e a comparação
  // futura de stale (Fase 4) precisam calcular sobre a mesma entrada.
  function fingerprintsDoEstado(ctx) {
    ctx = ctx || {};
    var mem = ctx.mem || {};
    var camadas = ehLista(mem.camadas) ? mem.camadas : [];
    var markers = [], musicas = [], i, cam;
    for (i = 0; i < camadas.length; i++) {
      cam = camadas[i] || {};
      if (cam.tipoGrade === "markers") {
        markers.push({ id: cam.id == null ? null : String(cam.id),
          cortes: cortesNumericos(cam.cutTimes) });
      } else {
        musicas.push({ id: cam.id == null ? null : String(cam.id),
          bpm: numeroOuNulo(cam.bpm),
          path: caminhoSeguro(cam.path || cam.arquivo || null),
          inicio: numeroOuNulo(cam.inicio), fim: numeroOuNulo(cam.fim),
          offset: numeroOuNulo(cam.offset),
          primeiraBatida: numeroOuNulo(cam.primeiraBatida) });
      }
    }
    var dec = mem.decupagens || {}, manifests = {}, chave;
    for (chave in dec) {
      if (!Object.prototype.hasOwnProperty.call(dec, chave)) { continue; }
      if (typeof dec[chave] === "string") { manifests[chave] = caminhoSeguro(dec[chave]); }
    }
    return fingerprints({
      sequence: { id: ctx.sequenceId == null ? null : String(ctx.sequenceId) },
      takes: { manifests: manifests },
      markers: markers,
      music: { camadas: musicas, cutOrigin: ctx.cutOrigin == null ? null : String(ctx.cutOrigin) }
    });
  }

  // Remove qualquer campo com cara de credencial e corta strings longas.
  function limpar(v, prof) {
    prof = prof || 0;
    if (prof > 6) { return null; }
    if (v == null || typeof v === "boolean") { return v; }
    if (typeof v === "number") { return isFinite(v) ? v : null; }
    if (typeof v === "string") {
      return v.length > LIMITE_STRING ? v.slice(0, LIMITE_STRING) + "…" : v;
    }
    if (ehLista(v)) {
      var arr = [], i;
      for (i = 0; i < v.length && i < 200; i++) { arr.push(limpar(v[i], prof + 1)); }
      return arr;
    }
    if (typeof v === "object") {
      var out = {}, k;
      for (k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) { continue; }
        if (PADRAO_SEGREDO.test(k)) { continue; }
        out[k] = limpar(v[k], prof + 1);
      }
      return out;
    }
    return null;
  }

  // Rotação por truncamento: passou do teto, fica só a metade mais nova
  // (em fronteira de linha) — mesma filosofia do painel.log.
  function rotacionar(fsMod, caminho, teto) {
    try {
      if (!fsMod.existsSync(caminho)) { return; }
      if (fsMod.statSync(caminho).size <= teto) { return; }
      var texto = fsMod.readFileSync(caminho, "utf8");
      var corte = texto.indexOf("\n", Math.floor(texto.length / 2));
      if (corte < 0) { fsMod.writeFileSync(caminho, "", "utf8"); return; }
      fsMod.writeFileSync(caminho, texto.slice(corte + 1), "utf8");
    } catch (eRot) {}
  }

  // Sessão crua: um operationId + registrar(evento, dados) que apende JSONL.
  // opts: { caminho, fs, tetoBytes, agora, semente }
  function sessao(opts) {
    opts = opts || {};
    var fsMod = opts.fs || null;
    if (!fsMod) { try { fsMod = require("fs"); } catch (eFs) { fsMod = null; } }
    var caminho = opts.caminho == null ? "" : String(opts.caminho);
    var teto = Number(opts.tetoBytes) > 0 ? Number(opts.tetoBytes) : TETO_PADRAO;
    var agora = typeof opts.agora === "function" ? opts.agora :
      function () { return new Date().toISOString(); };
    _contadorOp += 1;
    var operationId = "dir_" + fnv1a(String(opts.semente == null ? "" : opts.semente) +
      "|" + agora() + "|" + _contadorOp) + "_" + _contadorOp;

    function registrar(evento, dados) {
      try {
        if (!fsMod || !caminho) { return false; }
        var linha = { op: operationId, t: agora(), evento: String(evento || "") };
        var corpo = limpar(dados == null ? {} : dados), k;
        if (corpo && typeof corpo === "object" && !ehLista(corpo)) {
          for (k in corpo) {
            if (Object.prototype.hasOwnProperty.call(corpo, k) && !(k in linha)) {
              linha[k] = corpo[k];
            }
          }
        } else if (corpo != null) { linha.dados = corpo; }
        rotacionar(fsMod, caminho, teto);
        fsMod.appendFileSync(caminho, JSON.stringify(linha) + "\n", "utf8");
        return true;
      } catch (eReg) { return false; }
    }

    return { operationId: operationId, caminho: caminho, registrar: registrar };
  }

  // Sessão de UMA rodada do Diretor: monta o evento "pedido" a partir do
  // contexto real do fluxo.js e devolve os métodos dos outros 3 hooks.
  // ctx: { pasta, alvo, d, mem, sequenceId, regiao, origem, camadas, fps,
  //        fs?, tetoBytes?, agora? }  (fs/teto/agora só para teste)
  function sessaoDiretor(ctx) {
    try {
      ctx = ctx || {};
      var pasta = caminhoSeguro(ctx.pasta || "");
      var alvo = ctx.alvo || {};
      var d = ctx.d || {};
      var caminho = "";
      var fsMod = ctx.fs || null;
      if (!fsMod) { try { fsMod = require("fs"); } catch (eFs2) { fsMod = null; } }
      if (pasta && fsMod) {
        try {
          var pastaAnalise = pasta + "/analise";
          if (!fsMod.existsSync(pastaAnalise)) { fsMod.mkdirSync(pastaAnalise, { recursive: true }); }
          caminho = pastaAnalise + "/diretor-forense.jsonl";
        } catch (eDir) { caminho = ""; }
      }
      var fp = fingerprintsDoEstado({ mem: ctx.mem,
        sequenceId: ctx.sequenceId != null ? ctx.sequenceId : alvo.id,
        cutOrigin: d.cutOrigin });
      var s = sessao({ caminho: caminho, fs: fsMod, tetoBytes: ctx.tetoBytes,
        agora: ctx.agora, semente: String(alvo.id || "") });
      var camadas = ehLista(ctx.camadas) ? ctx.camadas : [];
      var nMarkers = 0, nMusicas = 0, totalCortesMarkers = 0, i, cam;
      for (i = 0; i < camadas.length; i++) {
        cam = camadas[i] || {};
        if (cam.tipoGrade === "markers") {
          nMarkers += 1;
          totalCortesMarkers += cortesNumericos(cam.cutTimes).length;
        } else { nMusicas += 1; }
      }
      s.registrar("pedido", {
        platform: (VIBE.env && (VIBE.env.so || VIBE.env.platform)) || null,
        sequencia: { id: alvo.id == null ? null : String(alvo.id),
          nome: alvo.nome == null ? null : String(alvo.nome) },
        pedido: { modo: d.modo || null, fonte: d.fonte || null,
          narrativa: d.narrativa || null, cpm: numeroOuNulo(d.cpm),
          estilo: d.estilo || null, cutOrigin: d.cutOrigin || null,
          corte: d.corte || null, origem: ctx.origem || null,
          criativo: !!(d.criativo && d.criativo.ligado),
          efeitos: !!(d.efeitos && d.efeitos.ligado),
          // WP5f (F11): a ordem e a lista fechada que o editor pediu
          ordem: (ctx.extra && ctx.extra.ordem) || (d.criativo && d.criativo.ordem) || null,
          pilhas: ehLista(ctx.extra && ctx.extra.pilhas) ? ctx.extra.pilhas.slice() : [],
          refs: numeroOuNulo(ctx.extra && ctx.extra.refs),
          completarCom: ehLista(ctx.extra && ctx.extra.completarCom) ? ctx.extra.completarCom.slice() : [],
          resumir: !!(ctx.extra && ctx.extra.resumir),
          repetir: !!(ctx.extra && ctx.extra.repetir) },
        material: { camadasMarkers: nMarkers, cortesMarkers: totalCortesMarkers,
          camadasMusica: nMusicas },
        regiao: ctx.regiao ? { inicio: numeroOuNulo(ctx.regiao.inicio),
          fim: numeroOuNulo(ctx.regiao.fim) } : null,
        fps: numeroOuNulo(ctx.fps),
        fingerprints: fp
      });

      function resposta(execDiretor) {
        try {
          var resumo = (execDiretor && (execDiretor.resumo || execDiretor.ultimaJson)) || {};
          var opcao = (resumo.opcoes && resumo.opcoes[0]) || {};
          return s.registrar("resposta", {
            motor: opcao.motor || null,
            fallback: opcao.fallback == null ? null : !!opcao.fallback,
            modelo: resumo.modelo || resumo.model || opcao.modelo || null,
            requestedCount: numeroOuNulo(resumo.quantidade_solicitada != null ?
              resumo.quantidade_solicitada : opcao.quantidade_solicitada),
            returnedCount: numeroOuNulo(resumo.quantidade_retornada != null ?
              resumo.quantidade_retornada : opcao.quantidade_retornada),
            avisos: numeroOuNulo(ehLista(execDiretor && execDiretor.avisos) ?
              execDiretor.avisos.length : null)
          });
        } catch (eResp) { return false; }
      }

      // info: { clipsPath?, clipsJson?, validacao? }
      function plano(info) {
        try {
          info = info || {};
          var dadosClips = info.clipsJson || null;
          if (!dadosClips && info.clipsPath && fsMod) {
            try { dadosClips = JSON.parse(fsMod.readFileSync(String(info.clipsPath), "utf8")); }
            catch (eLerClips) { dadosClips = null; }
          }
          var parsedCount = dadosClips && ehLista(dadosClips.clips) ?
            dadosClips.clips.length : null;
          var v = info.validacao || null;
          // WP5f (F11): o balanço que o motor escreveu no JSON dos clipes — é o
          // que prova «só ouro» e «vãos vazios anunciados» no aceite.
          var b = dadosClips && dadosClips.balanco && typeof dadosClips.balanco === "object" ?
            dadosClips.balanco : null;
          var balanco = b ? {
            ordem: b.ordem == null ? null : String(b.ordem),
            fonte: b.fonte && b.fonte.tipo ? String(b.fonte.tipo) : null,
            pilhas: b.fonte && ehLista(b.fonte.pilhas) ? b.fonte.pilhas.slice() : [],
            elenco: numeroOuNulo(b.elenco), usados: numeroOuNulo(b.usados),
            sobra: numeroOuNulo(b.sobra), vaosTotal: numeroOuNulo(b.vaos_total),
            vaosVazios: ehLista(b.vaos_vazios) ? b.vaos_vazios.slice() : [],
            fora: ehLista(b.fora) ? b.fora.length : 0,
            repetidos: numeroOuNulo(b.repetidos),
            completarCom: ehLista(b.completar_com) ? b.completar_com.slice() : [],
            pilhasUsadas: b.pilhas_usadas && typeof b.pilhas_usadas === "object" ? b.pilhas_usadas : {}
          } : null;
          return s.registrar("plano", {
            parsedCount: parsedCount,
            balanco: balanco,
            fps: numeroOuNulo(dadosClips && dadosClips.fps),
            validacao: v ? { ok: !!v.ok, marcadores: numeroOuNulo(v.marcadores),
              esperados: numeroOuNulo(v.esperados),
              encontrados: numeroOuNulo(v.encontrados) } : null
          });
        } catch (ePlano) { return false; }
      }

      // info: { resultado: "aceito"|"cancelado_previa"|"recusado_markers"|
      //         "cancelado"|"falha", mensagem?, erro? }
      function decisao(info) {
        try {
          info = info || {};
          return s.registrar("decisao", {
            resultado: String(info.resultado || ""),
            mensagem: info.mensagem == null ? null : String(info.mensagem),
            erro: info.erro == null ? null : String(info.erro)
          });
        } catch (eDec) { return false; }
      }

      return { operationId: s.operationId, caminho: s.caminho,
        registrar: s.registrar, resposta: resposta, plano: plano, decisao: decisao };
    } catch (eSessao) { return null; }
  }

  VIBE.diretorForense = {
    fnv1a: fnv1a,
    canonico: canonico,
    fingerprintDe: fingerprintDe,
    fingerprints: fingerprints,
    fingerprintsDoEstado: fingerprintsDoEstado,
    limpar: limpar,
    sessao: sessao,
    sessaoDiretor: sessaoDiretor
  };
})();
