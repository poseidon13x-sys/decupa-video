/* DECUPA.VIDEO v4 — Montar ▸ Som.
   Um único mapa da timeline alimenta waveform, BPM, sugestões e quantização.
   Nada é lido ao abrir: toda ida ao host começa num clique do editor. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ouvintes = [];
  function estadoVazio() {
    return { ocupado: false, mensagem: "Leia seus markers ou monte uma grade para começar.",
      contexto: null, mapa: null, markers: [], sugestoes: [], avisos: [], erro: "" };
  }
  var estado = estadoVazio();

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function publicar() {
    var foto = dados();
    for (var i = 0; i < ouvintes.length; i++) {
      try { ouvintes[i](foto); } catch (e) {}
    }
  }
  function dados() { return copia(estado); }
  function atualizar(patch) {
    for (var k in patch) { if (patch.hasOwnProperty(k)) { estado[k] = patch[k]; } }
    publicar();
  }
  function limparDerivados() {
    estado = estadoVazio();
    publicar();
  }
  // Proveniência (markers-proveniencia.js): o que entra na lista de CORTES do
  // editor é tudo que não é guia da batida (grid_*) — os dele e as sugestões
  // que ele aceitou. As guias nunca entram (gravação de 25/08: 19 -> 21).
  function markersDaCamada(lista) {
    var p = VIBE.markersProveniencia;
    return p && p.semGuias ? p.semGuias(lista || []) : (lista || []);
  }
  function markersDoEditor(lista) {
    var p = VIBE.markersProveniencia;
    return p && p.doEditor ? p.doEditor(lista || []) : (lista || []);
  }
  function tempos(markers) {
    var out = [];
    for (var i = 0; i < (markers || []).length; i++) {
      var t = Number(markers[i].t);
      if (isFinite(t) && t >= 0) { out.push(t); }
    }
    return out;
  }
  function erroLeigo(e) {
    return String(e && e.message || e || "não consegui concluir esta ação")
      .replace(/^ERRO\s*/i, "");
  }
  function jsonHost(raw) { return VIBE.ponte.jsonDe(raw); }
  function parseHost(raw) { return VIBE.ponte.parseOk(raw); }
  function plural(n, um, muitos) { return Number(n) === 1 ? um : muitos; }
  function fmtTempo(t) {
    var s = Math.max(0, Math.round(Number(t) || 0));
    return (Math.floor(s / 60) < 10 ? "0" : "") + Math.floor(s / 60) + ":" +
      (s % 60 < 10 ? "0" : "") + (s % 60);
  }
  function registrarSucesso(msg) {
    if (!VIBE.estado) { return; }
    if (VIBE.estado.dispensarFalha) { VIBE.estado.dispensarFalha(); }
    if (VIBE.estado.acao) { VIBE.estado.acao(msg); }
  }

  function janelasDaMusica(m) {
    if (m && m.janelas instanceof Array) { return m.janelas; }
    if (m && m.trechos instanceof Array) { return m.trechos; } // compat de teste/cache inicial
    return [];
  }
  function contextoDaBatida(t, mapa) {
    var musicas = (mapa && mapa.musicas) || [], melhor = null;
    for (var i = 0; i < musicas.length; i++) {
      var m = musicas[i], bpm = Number(m.bpm_sugerido), fase = Number(m.fase_s);
      var confianca = VIBE.portao.confiancaBatida(m, false);
      if (!confianca.ok || !(bpm > 0) || !isFinite(fase)) { continue; }
      var js = janelasDaMusica(m);
      for (var j = 0; j < js.length; j++) {
        var a = Number(js[j].inicio), b = Number(js[j].fim);
        if (t + 0.000001 < a || t - 0.000001 > b) { continue; }
        var c = {
          bpm: bpm, passo: 60.0 / bpm / 4.0,
          base: a + fase - Number(js[j].fonte_in || 0),
          inicio: a, fim: b, confianca: Number(m.confianca_batida) || 0,
          nome: String(m.nome || "")
        };
        if (!melhor || c.confianca > melhor.confianca) { melhor = c; }
      }
    }
    return melhor;
  }
  function _musicaSob(t, mapa) {
    var musicas = (mapa && mapa.musicas) || [];
    for (var i = 0; i < musicas.length; i++) {
      var js = janelasDaMusica(musicas[i]);
      for (var j = 0; j < js.length; j++) {
        if (t >= Number(js[j].inicio) - 0.000001 && t <= Number(js[j].fim) + 0.000001) {
          return musicas[i];
        }
      }
    }
    return null;
  }

  /* Régua fixa 1/16. O detalhe conserva o plano antigo (empurrar para o próximo
     tick livre), mas também conta quem disputou o mesmo ponto para pedir a
     escolha do editor ANTES de mover qualquer marker. */
  function detalharQuantizacao(markers, mapa) {
    var ordenados = (markers || []).slice();
    ordenados.sort(function (a, b) {
      var d = Number(a.t) - Number(b.t);
      return d || Number(a.ordem || 0) - Number(b.ordem || 0);
    });
    if (!ordenados.length) {
      return { plano: [], colisoes: 0, total: 0, valido: false, semBatida: [] };
    }
    var plano = new Array(), naturais = {}, colisoes = 0, anterior = -1, semBatida = [];
    for (var i = 0; i < ordenados.length; i++) {
      var t = Number(ordenados[i].t), ctx = contextoDaBatida(t, mapa);
      if (!(t >= 0)) { continue; }
      if (!ctx) {
        var m = _musicaSob(t, mapa);
        semBatida.push({ guid: String(ordenados[i].guid || ""), t: t,
          motivo: m ? String(m.nome || "a música") + " sem batida confiável ali"
                    : "fora de qualquer música" });
        continue;
      }
      var k = Math.round((t - ctx.base) / ctx.passo);
      var alvo = ctx.base + k * ctx.passo;
      var chaveNatural = alvo.toFixed(9);
      if (!naturais[chaveNatural]) { naturais[chaveNatural] = []; }
      naturais[chaveNatural].push(i);
      if (alvo <= anterior + 0.000001) {
        k = Math.ceil((anterior + 0.000002 - ctx.base) / ctx.passo);
        alvo = ctx.base + k * ctx.passo;
      }
      if (alvo < ctx.inicio - 0.000001 || alvo > ctx.fim + 0.000001) {
        semBatida.push({ guid: String(ordenados[i].guid || ""), t: t,
          motivo: "sem espaço livre na grade de " + (ctx.nome || "esta música") });
        continue;
      }
      plano.push({ guid: String(ordenados[i].guid || ""), de: t, para: alvo });
      anterior = alvo;
    }
    for (var chave in naturais) {
      if (naturais.hasOwnProperty(chave) && naturais[chave].length > 1) {
        colisoes += naturais[chave].length;
      }
    }
    return { plano: plano, colisoes: colisoes, total: ordenados.length,
      valido: plano.length > 0, semBatida: semBatida };
  }
  function planejarQuantizacao(markers, mapa) {
    return detalharQuantizacao(markers, mapa).plano;
  }

  function fmtSegundosPreciso(t) {
    return Math.max(0, Number(t) || 0).toFixed(3).replace(".", ",");
  }
  function fimRealDaMusica(mapa) {
    var musicas = (mapa && mapa.musicas) || [], fim = -1;
    for (var i = 0; i < musicas.length; i++) {
      var js = janelasDaMusica(musicas[i]);
      for (var j = 0; j < js.length; j++) {
        var atual = Number(js[j] && js[j].fim);
        if (isFinite(atual) && atual > fim) { fim = atual; }
      }
    }
    return fim;
  }
  function avisosDaLeitura(host, mapa) {
    host = host || {};
    var markers = host.markers || [], avisos = [];
    var dentro = Math.max(0, Math.round(Number(host.markersDeClipes) || 0));
    if (dentro > 0) {
      avisos.push("Achei " + markers.length + " na timeline. Há mais " + dentro +
        " dentro de clipes; eles não entram nesta grade.");
    }
    var fimMusica = fimRealDaMusica(mapa), ultimo = -1;
    for (var i = 0; i < markers.length; i++) {
      var t = Number(markers[i] && markers[i].t);
      if (isFinite(t) && t > ultimo) { ultimo = t; }
    }
    if (fimMusica >= 0 && ultimo > fimMusica + 0.000001) {
      avisos.push("O último marker está em " + fmtSegundosPreciso(ultimo) +
        " s, depois da música (" + fmtSegundosPreciso(fimMusica) +
        " s). O último vão fica fora da música.");
    }
    return avisos;
  }

  function mapaDev(ctx) {
    return {
      path: "C:/dev/trilha_obra.json", sequenceId: ctx.sequenceID, dur_s: 74,
      assinatura: "dev", energia: { passo_s: 0.05,
        v: [0.1,0.2,0.5,0.8,0.4,0.2,0.7,1,0.5,0.2,0.4,0.7,0.3,0.1] },
      musicas: [{ nome: "drop.mp3", path: "F:/MIDIA/drop.mp3", trechos: 1,
        janelas: [{ inicio: 0, fim: 74, fonte_in: 0, fonte_out: 74 }],
        bpm_sugerido: 124, fase_s: 0.12, confianca_batida: 0.82,
        batida_confiavel: true }],
      trechos: 1, drops: [16.5, 48], fills: 3, silencios: 0,
      sugestoes: [{ t: 4.0, motivo: "acento", forca: 0.8 },
        { t: 16.5, motivo: "virada", forca: 1 }], avisos: []
    };
  }

  function salvarMapa(ctx, mapa, host) {
    var mem = VIBE.ponte.lerMemoria() || {};
    var porSeq = mem.trilhasPorSequencia || {};
    // a marca do host tem UM formato (fluxo.js::marcaDaTrilhaHost): era JSON aqui
    // e «a|b;c» lá, e o aviso «a trilha mudou» ficava ligado para sempre
    var marca = "";
    try {
      marca = VIBE.fluxoTrilha && VIBE.fluxoTrilha.marcaDaTrilhaHost ?
        String(VIBE.fluxoTrilha.marcaDaTrilhaHost(host)) : JSON.stringify((host || {}).clipes || []);
    } catch (eMarca) { marca = JSON.stringify((host || {}).clipes || []); }
    var entrada = { path: mapa.path, sequenceId: mapa.sequenceId || ctx.sequenceID,
      assinatura: mapa.assinatura || "", marcaHost: marca,
      lidoEm: Date.now(), resumo: mapa };
    porSeq[String(ctx.sequenceID)] = entrada;
    VIBE.ponte.salvarMemoria({ trilha: entrada, trilhasPorSequencia: porSeq });
  }

  function aplicarGrade(markers, mapa) {
    if (!VIBE.fluxoGrade || !VIBE.fluxoGrade.aplicarMarkers) {
      return Promise.reject(new Error("O motor da grade não carregou. Reabra o painel."));
    }
    return Promise.resolve(VIBE.fluxoGrade.aplicarMarkers(tempos(markers), mapa));
  }

  function analisarHost(ctx, host) {
    var caminho = VIBE.ponte.gravarTmp("trilha_host.json", JSON.stringify(host));
    var pasta = VIBE.ponte.pastaTrabalho();
    return VIBE.ponte.rodarPython(VIBE.ponte.BRAIN + "/editar/trilha_timeline.py",
      [caminho, pasta, "--cortes", tempos(host.markers).join(",")],
      function (p) {
        if (p && p.etapa) { atualizar({ mensagem: p.etapa }); }
      }, { mock: { msTotal: 500, passos: ["Ouvindo a timeline…", "Lendo a batida…"],
        ultimaJson: mapaDev(ctx) } }).then(function (ex) {
          var mapa = ex && (ex.ultimaJson || ex.estimativa);
          if (!mapa) { throw new Error("não consegui ouvir a trilha desta timeline"); }
          return mapa;
        });
  }

  function ler(porta) {
    if (estado.ocupado) { return Promise.reject(new Error("Aguarde a leitura atual terminar.")); }
    atualizar({ ocupado: true, erro: "", sugestoes: [], avisos: [], mensagem: "Lendo a timeline…" });
    var ctx, host, mapa;
    return VIBE.sequenceContext.resolverAcao("Ler os markers no Som").then(function (foto) {
      ctx = foto;
      return VIBE.ponte.evalJsx("editarLerTrilhaTimeline", [ctx.sequenceID]);
    }).then(function (raw) {
      host = jsonHost(raw) || {};
      host.markers = host.markers || [];
      if (!host.clipes || !host.clipes.length) {
        mapa = { path: "", sequenceId: ctx.sequenceID, dur_s: Number(host.fim_s) || 0,
          assinatura: "", energia: { passo_s: 0.05, v: [] }, musicas: [], trechos: 0,
          drops: [], fills: 0, silencios: 0, sugestoes: [],
          avisos: ["não achei música nesta timeline"] };
        return mapa;
      }
      return analisarHost(ctx, host).then(function (lido) { mapa = lido; return mapa; });
    }).then(function () {
      salvarMapa(ctx, mapa, host);
      // a camada de markers é dos CORTES do editor: as guias da batida (grid_*)
      // ficam de fora (gravação de 25/08: a leitura engolia as guias, 19 -> 21)
      var cortesDoEditor = markersDaCamada(host.markers);
      if (cortesDoEditor.length < 2) { return { ok: false, poucos: true }; }
      return aplicarGrade(cortesDoEditor, mapa);
    }).then(function (grade) {
      var n = markersDaCamada(host.markers).length;
      atualizar({ ocupado: false, contexto: ctx, mapa: mapa, markers: host.markers || [],
        sugestoes: porta === "sugestoes" ? (mapa.sugestoes || []) : [], avisos: avisosDaLeitura(host, mapa),
        mensagem: n + " marker" + (n === 1 ? "" : "s") + " lido" + (n === 1 ? "" : "s") +
          (mapa.musicas && mapa.musicas.length ? " · onda da timeline pronta" : " · sem música para desenhar a onda") });
      registrarSucesso(n + " " + plural(n, "marker lido", "markers lidos") + " na timeline");
      if (grade && grade.poucos && VIBE.ui) {
        VIBE.ui.toast("Achei " + n + " " + plural(n, "marker", "markers") + ". Marque pelo menos 2 e clique de novo.", "info");
      }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e);
      atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, "erro"); }
      throw e;
    }).then(function (resultado) {
      if (VIBE.sequenceContext.encerrarAcao) { VIBE.sequenceContext.encerrarAcao(ctx); }
      return resultado;
    }, function (erro) {
      if (VIBE.sequenceContext.encerrarAcao) { VIBE.sequenceContext.encerrarAcao(ctx); }
      throw erro;
    });
  }

  // ST (26/08): sequência de decupagem é acervo — o painel nem tenta escrever
  // marker nela (o jsx também recusa). Ler pode; plantar/quantizar/apagar não.
  function recusarDecupagem(ctx) {
    var api = VIBE.sequenciaTrabalho;
    if (!ctx || !api || !api.ehDecupagem) { return ctx; }
    if (api.ehDecupagem({ id: ctx.sequenceID, nome: ctx.nome })) {
      throw new Error("«" + String(ctx.nome || "esta sequência") +
        "» é uma sequência de decupagem — não mexo nos markers dela. Trabalho numa cópia de trabalho (Montar ▸ Música).");
    }
    return ctx;
  }
  function conferirMesmaTimeline(ctx) {
    return VIBE.sequenceContext.capturar("Montar ▸ Som").then(function (agora) {
      if (!ctx || String(agora.sequenceID) !== String(ctx.sequenceID)) {
        throw new Error("A timeline mudou. Leia os markers de novo antes de continuar.");
      }
      return recusarDecupagem(agora);
    });
  }

  function relerMarkersSemOuvir(sequenceID) {
    // D36 (27/08): só um ID em string vale — quantizar() encadeava
    // conferirMesmaTimeline(ctx).then(relerMarkersSemOuvir) e o CONTEXTO
    // inteiro virava "[object Object]" no host («sem sequência ativa»).
    var seq = (typeof sequenceID === "string" && sequenceID) ? sequenceID
      : String(estado.contexto && estado.contexto.sequenceID || "");
    return VIBE.ponte.evalJsx("editarLerMarkersDetalhados", [seq])
      .then(function (raw) { return (jsonHost(raw) || {}).markers || []; });
  }
  // A régua relida DE VERDADE, sem aplicar grade nenhuma. É o que o card «Onde
  // os cortes vão cair?» precisa depois de plantar ou retirar guias: o eco não
  // pode vir do cache de antes do gesto (aceite vivo 2, 26/08 — a régua tinha
  // 57 guias e o braço dizia «as guias não estão na régua»). Mesmo leitor de
  // sempre (relerMarkersSemOuvir); a única novidade é resolver o contexto
  // quando o Som ainda não leu esta timeline nesta sessão — o caso do card
  // hospedado na Livre, que nunca abriu a aba Som. Diferente de ler(): NÃO
  // cria camada de markers, só atualiza o que está na régua.
  function relerRegua() {
    var atual = estado.contexto;
    var foto = (atual && atual.sequenceID)
      ? Promise.resolve(atual)
      : Promise.resolve(VIBE.sequenceContext.fotografar("Montar ▸ Som"));
    return foto.then(function (ctx) {
      return relerMarkersSemOuvir(ctx.sequenceID).then(function (markers) {
        atualizar({ contexto: ctx, markers: markers || [] });
        return dados();
      });
    }).catch(function () {
      // releitura é conforto, não gesto: falhar não pode virar erro na cara de
      // quem só clicou num toggle — o cache antigo continua e a vida segue
      return dados();
    });
  }

  function adicionarSugestoes() {
    var lista = (estado.sugestoes || []).slice(), ctx = estado.contexto, mapa = estado.mapa;
    if (!lista.length) { return Promise.reject(new Error("Não há sugestões esperando confirmação.")); }
    atualizar({ ocupado: true, erro: "", mensagem: "Adicionando as sugestões…" });
    return conferirMesmaTimeline(ctx).then(function () {
      var csv = lista.map(function (s) { return Number(s.t).toFixed(6); }).join(",");
      return VIBE.ponte.evalJsx("editarPlantarMarkers",
        [csv, "trilha", "3", ctx.sequenceID]);
    }).then(function (raw) {
      parseHost(raw);
      return relerMarkersSemOuvir();
    }).then(function (markers) {
      return aplicarGrade(markersDaCamada(markers), mapa).then(function () { return markers; });
    }).then(function (markers) {
      atualizar({ ocupado: false, markers: markers, sugestoes: [],
        mensagem: lista.length + " " + plural(lista.length, "sugestão adicionada", "sugestões adicionadas") +
          " como marker na timeline" });
      registrarSucesso(lista.length + " " + plural(lista.length, "sugestão adicionada", "sugestões adicionadas"));
      if (VIBE.ui) { VIBE.ui.toast(lista.length + " " + plural(lista.length, "sugestão virou marker", "sugestões viraram markers") + " na timeline.", "ok"); }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  function quantizar() {
    var ctx = estado.contexto, mapa = estado.mapa, antes, detalhe;
    var CANCELADA = {};
    if (!ctx || !mapa) { return Promise.reject(new Error("Leia os markers antes de quantizar.")); }
    atualizar({ ocupado: true, erro: "", mensagem: "Conferindo a régua 1/16…" });
    return conferirMesmaTimeline(ctx).then(function () { return relerMarkersSemOuvir(); }).then(function (markers) {
      // só os cortes do editor entram no plano: as guias da batida ficam paradas
      antes = markersDaCamada(markers);
      detalhe = detalharQuantizacao(antes, mapa);
      if (!detalhe.plano.length) {
        throw new Error("Nenhum marker está sobre batida confiável — confira as grades.");
      }
      if (!detalhe.colisoes) {
        return VIBE.ponte.evalJsx("editarQuantizarMarkers",
          [JSON.stringify(detalhe.plano), ctx.sequenceID]);
      }
      return new Promise(function (res) {
        VIBE.ui.modal({
          titulo: "Markers no mesmo ponto", familia: "vio",
          corpoHtml: detalhe.colisoes + " dos seus " + detalhe.total +
            " markers caem no mesmo ponto da grade. Empurro os que colidem para o próximo espaço livre, ou você prefere ajustar na timeline?",
          ok: "Empurrar", cancelar: "Ajustar eu mesmo",
          aoOk: function () { res(true); }, aoCancelar: function () { res(false); }
        });
      }).then(function (empurrar) {
        if (!empurrar) {
          atualizar({ ocupado: false,
            mensagem: "Quantização cancelada — nenhum marker foi movido. Ajuste na timeline e tente de novo." });
          if (VIBE.ui && VIBE.ui.toast) {
            VIBE.ui.toast("Nenhum marker foi movido. Ajuste na timeline e tente de novo.", "info");
          }
          return CANCELADA;
        }
        return VIBE.ponte.evalJsx("editarQuantizarMarkers",
          [JSON.stringify(detalhe.plano), ctx.sequenceID]);
      });
    }).then(function (raw) {
      if (raw === CANCELADA) { return CANCELADA; }
      jsonHost(raw); return relerMarkersSemOuvir();
    }).then(function (markers) {
      if (markers === CANCELADA) { return CANCELADA; }
      return aplicarGrade(markersDaCamada(markers), mapa).then(function () { return markers; });
    }).then(function (markers) {
      if (markers === CANCELADA) { return dados(); }
      var movidos = 0, porGuid = {}, iG;
      for (iG = 0; iG < markers.length; iG++) { porGuid[String(markers[iG].guid || "")] = markers[iG]; }
      for (var i = 0; i < antes.length; i++) {
        var depois = porGuid[String(antes[i].guid || "")];
        if (depois && Math.abs(Number(antes[i].t) - Number(depois.t)) > 0.000001) { movidos++; }
      }
      // plano de VOLTA (desfazer): cada marker que o plano mexeu, de volta pro
      // tempo que tinha ANTES — mesmo motor do quantizar, casado por GUID
      var voltaNova = null;
      if (movidos > 0) {
        var guidsPlano = {}, volta = [], iV;
        for (iV = 0; iV < detalhe.plano.length; iV++) { guidsPlano[String(detalhe.plano[iV].guid)] = true; }
        for (iV = 0; iV < antes.length; iV++) {
          if (guidsPlano[String(antes[iV].guid)]) {
            volta.push({ guid: String(antes[iV].guid), para: Number(antes[iV].t) });
          }
        }
        volta.sort(function (x, y) { return x.para - y.para; });
        if (volta.length) { voltaNova = { sequenceID: String(ctx.sequenceID), plano: volta }; }
      }
      var deixados = detalhe.semBatida.length ? " · " + detalhe.semBatida.length +
        " ficaram onde estavam (" + detalhe.semBatida[0].motivo + ")" : "";
      atualizar({ ocupado: false, markers: markers,
        ultimaQuantizacao: voltaNova || estado.ultimaQuantizacao || null,
        mensagem: movidos + " de " + detalhe.plano.length +
          " ajustados na régua 1/16" + deixados + " · ordem preservada" });
      var nEditor = antes.length;
      registrarSucesso("quantização pronta · " + nEditor + " " + plural(nEditor, "marker", "markers"));
      if (VIBE.ui) { VIBE.ui.toast("Quantização pronta: " + nEditor + " " + plural(nEditor, "marker", "markers") + ", mesma ordem.", "ok"); }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  /* Desfaz a última quantização desta sessão: devolve cada marker que ela
     moveu pro tempo original, pelo MESMO motor (editarQuantizarMarkers — duas
     fases, validação de ordem, rollback), casando por GUID. */
  function desfazerQuantizacao() {
    var u = estado.ultimaQuantizacao, ctx = estado.contexto;
    if (!u || !(u.plano || []).length || !ctx) {
      return Promise.reject(new Error("Não há quantização para desfazer."));
    }
    if (String(u.sequenceID) !== String(ctx.sequenceID)) {
      return Promise.reject(new Error("A quantização foi em outra timeline. Leia os markers dela antes de desfazer."));
    }
    atualizar({ ocupado: true, erro: "", mensagem: "Devolvendo os markers pro lugar…" });
    return conferirMesmaTimeline(ctx).then(function () {
      return VIBE.ponte.evalJsx("editarQuantizarMarkers",
        [JSON.stringify(u.plano), ctx.sequenceID]);
    }).then(function (raw) {
      jsonHost(raw); return relerMarkersSemOuvir();
    }).then(function (markers) {
      return aplicarGrade(markersDaCamada(markers), estado.mapa).then(function () { return markers; });
    }).then(function (markers) {
      var n = u.plano.length;
      atualizar({ ocupado: false, markers: markers, ultimaQuantizacao: null,
        mensagem: n + " " + plural(n, "marker de volta ao lugar original", "markers de volta ao lugar original") });
      registrarSucesso("quantização desfeita");
      if (VIBE.ui) { VIBE.ui.toast("Quantização desfeita: " + n + " " + plural(n, "marker voltou", "markers voltaram") + " pro lugar.", "ok"); }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  /* Apaga SÓ os markers do editor (por GUID — as guias da batida grid_* e as
     sugestões «trilha» ficam). Não exige leitura prévia (o contexto é
     capturado na hora), confirma ANTES (destrutivo: não dá pra desfazer pelo
     painel) e apaga em lote até restar zero (editarApagarMarkersPorGuid). */
  function apagarMeusMarkers() {
    var ctx, SEM = {}, CANCELOU = {}, meus = [];
    atualizar({ ocupado: true, erro: "", mensagem: "Contando os seus markers…" });
    return VIBE.sequenceContext.capturar("Montar ▸ Som").then(function (agora) {
      ctx = recusarDecupagem(agora);
      return VIBE.ponte.evalJsx("editarLerMarkersDetalhados", [ctx.sequenceID]);
    }).then(function (raw) {
      var todos = (jsonHost(raw) || {}).markers || [];
      meus = markersDoEditor(todos);
      if (!meus.length) {
        atualizar({ ocupado: false, mensagem: todos.length ?
          "Nesta timeline só há guias e sugestões do DECUPA — nenhum marker seu." :
          "Não há markers nesta timeline." });
        if (VIBE.ui) { VIBE.ui.toast("Não há marker seu nesta timeline pra apagar.", "info"); }
        return SEM;
      }
      return new Promise(function (res) {
        VIBE.ui.modal({
          titulo: "Apagar meus markers", familia: "vio",
          corpoHtml: "Vou apagar os " + meus.length + " " + plural(meus.length, "marker seu", "markers seus") +
            " desta timeline. As guias da batida e as sugestões do DECUPA ficam; os clipes e os cortes não mudam — " +
            "não dá pra desfazer pelo painel.",
          ok: "Apagar os meus", cancelar: "Deixar como está",
          aoOk: function () { res(meus.length); }, aoCancelar: function () { res(CANCELOU); }
        });
      });
    }).then(function (total) {
      if (total === SEM) { return dados(); }
      if (total === CANCELOU) {
        atualizar({ ocupado: false, mensagem: "Nenhum marker foi apagado." });
        if (VIBE.ui) { VIBE.ui.toast("Nenhum marker foi apagado.", "info"); }
        return dados();
      }
      atualizar({ ocupado: true, mensagem: "Apagando os seus markers…" });
      var guids = [], i;
      for (i = 0; i < meus.length; i++) { if (meus[i].guid) { guids.push(String(meus[i].guid)); } }
      var apagados = 0, voltas = 0;
      function lote() {
        return VIBE.ponte.evalJsx("editarApagarMarkersPorGuid",
          [guids.join(","), "400", ctx.sequenceID]).then(function (raw) {
            var r = jsonHost(raw) || {};
            apagados += Number(r.apagados) || 0;
            voltas++;
            if (Number(r.restam) > 0 && voltas < 60) { return lote(); }
            return apagados;
          });
      }
      return lote().then(function (n) {
        var patch = { ocupado: false,
          mensagem: n + " " + plural(n, "marker seu apagado", "markers seus apagados") + " da timeline" };
        if (estado.contexto && String(estado.contexto.sequenceID) === String(ctx.sequenceID)) {
          return relerMarkersSemOuvir().then(function (markers) {
            patch.markers = markers;
            atualizar(patch);
            registrarSucesso(n + " " + plural(n, "marker seu apagado", "markers seus apagados"));
            if (VIBE.ui) { VIBE.ui.toast("Pronto: " + n + " " + plural(n, "marker seu apagado", "markers seus apagados") + ". As guias do DECUPA ficaram.", "ok"); }
            return dados();
          });
        }
        atualizar(patch);
        registrarSucesso(n + " " + plural(n, "marker seu apagado", "markers seus apagados"));
        if (VIBE.ui) { VIBE.ui.toast("Pronto: " + n + " " + plural(n, "marker seu apagado", "markers seus apagados") + ". As guias do DECUPA ficaram.", "ok"); }
        return dados();
      });
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  /* Tira SÓ as guias da batida que o DECUPA plantou (grid_*); os markers do
     editor e as sugestões ficam. A grade continua guardada no projeto — o
     motor é avisado (fluxoGrade.marcarGuiasForaDaRegua) e «Usar markers da
     batida» recoloca. Não é destrutivo para o editor: sem modal. */
  function apagarGuiasDoPlugin() {
    var ctx;
    atualizar({ ocupado: true, erro: "", mensagem: "Tirando as guias da batida…" });
    return VIBE.sequenceContext.capturar("Montar ▸ Som").then(function (agora) {
      ctx = recusarDecupagem(agora);
      var apagados = 0, voltas = 0;
      function lote() {
        return VIBE.ponte.evalJsx("editarLimparGridLote",
          ["", "400", ctx.sequenceID]).then(function (raw) {
            var r = jsonHost(raw) || {};
            apagados += Number(r.apagados) || 0;
            voltas++;
            if (Number(r.restam) > 0 && voltas < 60) { return lote(); }
            return apagados;
          });
      }
      return lote();
    }).then(function (n) {
      try {
        if (VIBE.fluxoGrade && VIBE.fluxoGrade.marcarGuiasForaDaRegua) {
          VIBE.fluxoGrade.marcarGuiasForaDaRegua(ctx.sequenceID);
        }
      } catch (eGrade) {}
      if (estado.contexto && String(estado.contexto.sequenceID) === String(ctx.sequenceID)) {
        return relerMarkersSemOuvir().then(function (markers) { return { n: n, markers: markers }; });
      }
      return { n: n, markers: null };
    }).then(function (x) {
      var patch = { ocupado: false,
        mensagem: x.n + " " + plural(x.n, "guia da batida saiu da régua", "guias da batida saíram da régua") +
          " · a grade continua guardada" };
      if (x.markers) { patch.markers = x.markers; }
      atualizar(patch);
      registrarSucesso(x.n + " " + plural(x.n, "guia retirada", "guias retiradas"));
      if (VIBE.ui) {
        VIBE.ui.toast("Tirei " + x.n + " " + plural(x.n, "guia da batida", "guias da batida") +
          "; os markers seus ficaram. «Automático, na batida», em «Onde os cortes " +
          "vão cair?», recoloca as guias.", "ok");
      }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  function limparSugestoes() {
    var ctx;
    atualizar({ ocupado: true, erro: "", mensagem: "Tirando os marcadores que eu sugeri…" });
    return VIBE.sequenceContext.capturar("Montar ▸ Som").then(function (agora) {
      ctx = recusarDecupagem(agora);
      var apagados = 0, voltas = 0;
      function lote() {
        return VIBE.ponte.evalJsx("editarLimparGridLote",
          ["trilha", "400", ctx.sequenceID]).then(function (raw) {
            var r = jsonHost(raw) || {};
            apagados += Number(r.apagados) || 0;
            voltas++;
            if (Number(r.restam) > 0 && voltas < 40) { return lote(); }
            return apagados;
          });
      }
      return lote();
    }).then(function (n) {
      // a lista lida ficou velha: quem sobrou na régua só o host sabe dizer.
      // Só relê se a leitura guardada for DESTA timeline.
      if (estado.contexto && String(estado.contexto.sequenceID) === String(ctx.sequenceID)) {
        return relerMarkersSemOuvir().then(function (markers) {
          return { n: n, markers: markers };
        });
      }
      return { n: n, markers: null };
    }).then(function (x) {
      var patch = { ocupado: false, sugestoes: [],
        mensagem: x.n + " " + plural(x.n, "marcador que eu sugeri saiu da régua",
          "marcadores que eu sugeri saíram da régua") };
      if (x.markers) { patch.markers = x.markers; }
      atualizar(patch);
      registrarSucesso(x.n + " " + plural(x.n, "sugestão retirada", "sugestões retiradas"));
      if (VIBE.ui) {
        VIBE.ui.toast("Tirei os marcadores que eu tinha sugerido; os seus ficaram.", "ok");
      }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  function promoverDrop() {
    var ctx = estado.contexto;
    if (!ctx) { return Promise.reject(new Error("Leia os markers antes de marcar o drop.")); }
    atualizar({ ocupado: true, erro: "", mensagem: "Promovendo o marker sob o playhead…" });
    return conferirMesmaTimeline(ctx).then(function () {
      return VIBE.ponte.evalJsx("editarPromoverMarkerDrop", [ctx.sequenceID]);
    }).then(function (raw) {
      var r = jsonHost(raw);
      return relerMarkersSemOuvir().then(function (markers) { return { r: r, markers: markers }; });
    }).then(function (x) {
      atualizar({ ocupado: false, markers: x.markers,
        // o tempo CRU do drop (da TIMELINE) fica público: quem quiser escrever
        // esse drop na grade da música precisa do número, não do texto
        // arredondado da mensagem — meio segundo de erro é audível. Carimbado
        // com a timeline pra ninguém escrever na grade de outra sequência.
        ultimoDrop: { t: Number(x.r.t), guid: String(x.r.guid || ""),
          sequenceID: String(ctx.sequenceID) },
        mensagem: "Drop promovido no playhead (" + fmtTempo(x.r.t) + ") · " +
          x.r.totalDrops + " " + plural(x.r.totalDrops, "marker roxo", "markers roxos") + " na timeline" });
      registrarSucesso("drop promovido · " + x.r.totalDrops + " " + plural(x.r.totalDrops, "drop", "drops"));
      if (VIBE.ui) { VIBE.ui.toast("Marker no playhead (" + fmtTempo(x.r.t) + ") promovido a drop roxo.", "ok"); }
      return dados();
    }).catch(function (e) {
      var msg = erroLeigo(e); atualizar({ ocupado: false, erro: msg, mensagem: msg });
      if (VIBE.ui) { VIBE.ui.toast(msg, "erro"); } throw e;
    });
  }

  function abrirAnaliseAutomatica(host, aoFechar) {
    if (!VIBE.fluxoGrade || !VIBE.fluxoGrade.abrirAssistente) {
      if (VIBE.ui) { VIBE.ui.toast("O assistente da música não carregou. Reabra o painel.", "erro"); }
      return;
    }
    VIBE.fluxoGrade.abrirAssistente(host, aoFechar);
  }

  function assinar(fn) {
    if (typeof fn !== "function") { return function () {}; }
    ouvintes.push(fn); fn(dados());
    return function () {
      var i = ouvintes.indexOf(fn); if (i >= 0) { ouvintes.splice(i, 1); }
    };
  }

  if (VIBE.sequenceContext && VIBE.sequenceContext.assinar) {
    VIBE.sequenceContext.assinar(function (evento) {
      if (!evento) { return; }
      if (evento.tipo === "projeto-trocando") { limparDerivados(); return; }
      if (evento.tipo === "contexto" && estado.contexto && evento.contexto &&
          (String(estado.contexto.projectId || "") !== String(evento.contexto.projectId || "") ||
           String(estado.contexto.sequenceID || "") !== String(evento.contexto.sequenceID || ""))) {
        limparDerivados();
      }
    });
  }

  VIBE.som = {
    dados: dados, assinar: assinar,
    lerMeusCortes: function () { return ler("markers"); },
    sugerirMais: function () { return ler("sugestoes"); },
    adicionarSugestoes: adicionarSugestoes,
    limparSugestoes: limparSugestoes,
    apagarMeusMarkers: apagarMeusMarkers,
    apagarGuiasDoPlugin: apagarGuiasDoPlugin,
    relerRegua: relerRegua,
    markersDaCamada: markersDaCamada,
    desfazerQuantizacao: desfazerQuantizacao,
    quantizar: quantizar, promoverDrop: promoverDrop,
    abrirAnaliseAutomatica: abrirAnaliseAutomatica,
    planejarQuantizacao: planejarQuantizacao,
    detalharQuantizacao: detalharQuantizacao,
    avisosDaLeitura: avisosDaLeitura,
    temBatidaEm: function (t) { return !!contextoDaBatida(Number(t), estado.mapa); },
    _musicaSob: _musicaSob
  };
})();
